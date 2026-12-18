import { BRANCH_WIDTH } from '../shared/branch-size.ts'
import { tempMark, tempMs } from '../shared/temp-timing.ts'
import type Database from 'better-sqlite3'

interface ForeignKeyRow {
  from: string
  on_delete: string
}

const TASKS_NEXT = `
CREATE TABLE tasks_next (
  id TEXT PRIMARY KEY,
  text TEXT NOT NULL DEFAULT '',
  done INTEGER NOT NULL DEFAULT 0 CHECK (done IN (0, 1)),
  dateCreated TEXT NOT NULL,
  dateCompleted TEXT,
  parentId TEXT REFERENCES tasks_next(id) ON DELETE CASCADE,
  x REAL NOT NULL DEFAULT 0,
  y REAL NOT NULL DEFAULT 0,
  width REAL NOT NULL DEFAULT ${BRANCH_WIDTH},
  height REAL NOT NULL DEFAULT 0,
  side TEXT NOT NULL DEFAULT 'main' CHECK (side IN ('main', 'right')),
  orderIndex INTEGER NOT NULL DEFAULT 0,
  carriedFromId TEXT,
  chainId TEXT NOT NULL DEFAULT '',
  droppedAt TEXT,
  projectId TEXT,
  projectHoldDismissed INTEGER NOT NULL DEFAULT 0
);
`

const TASKS_INDEXES = `
CREATE INDEX IF NOT EXISTS idx_tasks_date ON tasks(dateCreated, side, orderIndex);
CREATE INDEX IF NOT EXISTS idx_tasks_parent ON tasks(parentId);
CREATE INDEX IF NOT EXISTS idx_tasks_completed ON tasks(dateCompleted);
CREATE UNIQUE INDEX IF NOT EXISTS idx_tasks_chain_date ON tasks(chainId, dateCreated);
CREATE INDEX IF NOT EXISTS idx_tasks_carried_from ON tasks(carriedFromId);
`

// Created only after ensureProjectColumn adds the column: an old tasks table has no projectId, and
// CREATE INDEX fails on a missing column even with IF NOT EXISTS.
const TASKS_PROJECT_INDEX = `
CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(projectId);
`

// Same reason as the project index: SCHEMA cannot declare it, because on an old notebook the tasks
// table still holds `done` when SCHEMA runs. It is applied after convertDoneToStatus, on every boot,
// so a rebuild that dropped the table and its indexes gets it back.
const TASKS_STATUS_INDEX = `
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status, dateCreated, orderIndex);
`

// The checkbox's third state moved the stored fact from a 0/1 `done` column to a named `status`, so
// one rebuild carries every surviving column across and derives the status from the old flag.
// A foreign key cannot be added by ALTER, hence the rebuild rather than an ALTER.
const TASKS_STATUS_NEXT = `
CREATE TABLE tasks_status_next (
  id TEXT PRIMARY KEY,
  text TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'unchecked'
    CHECK (status IN ('unchecked', 'checked', 'idea')),
  dateCreated TEXT NOT NULL,
  dateCompleted TEXT,
  parentId TEXT REFERENCES tasks_status_next(id) ON DELETE CASCADE,
  x REAL NOT NULL DEFAULT 0,
  y REAL NOT NULL DEFAULT 0,
  width REAL NOT NULL DEFAULT ${BRANCH_WIDTH},
  height REAL NOT NULL DEFAULT 0,
  side TEXT NOT NULL DEFAULT 'main' CHECK (side IN ('main', 'right')),
  orderIndex INTEGER NOT NULL DEFAULT 0,
  carriedFromId TEXT,
  chainId TEXT NOT NULL DEFAULT '',
  droppedAt TEXT,
  projectId TEXT,
  projectHoldDismissed INTEGER NOT NULL DEFAULT 0
);
`

// A migrated column cannot gain a foreign key through ALTER, so the delete that would have cascaded
// is done here instead. Fresh databases declare the constraint and never install this.
const CLEAR_PROJECT_ON_BRIEF_DELETE = `
CREATE TRIGGER IF NOT EXISTS tasks_clear_project_on_brief_delete
AFTER DELETE ON aiBriefs
BEGIN
  UPDATE tasks SET projectId = NULL WHERE projectId = OLD.id;
END;
`

const FILL_CHAIN = `
CREATE TRIGGER IF NOT EXISTS tasks_fill_chain
AFTER INSERT ON tasks
WHEN NEW.chainId = ''
BEGIN
  UPDATE tasks SET chainId = NEW.id WHERE id = NEW.id;
END;
`

function parentDeleteAction(db: Database.Database): string | null {
  const keys = db.prepare('PRAGMA foreign_key_list(tasks)').all() as ForeignKeyRow[]
  const parent = keys.find((key) => key.from === 'parentId')
  return parent ? parent.on_delete.toUpperCase() : null
}

function taskColumns(db: Database.Database): Set<string> {
  const rows = db.prepare('PRAGMA table_info(tasks)').all() as { name: string }[]
  return new Set(rows.map((row) => row.name))
}

function ensureTaskSize(db: Database.Database): void {
  const columns = taskColumns(db)
  if (!columns.has('width')) {
    db.exec(`ALTER TABLE tasks ADD COLUMN width REAL NOT NULL DEFAULT ${BRANCH_WIDTH}`)
  }
  if (!columns.has('height')) {
    db.exec('ALTER TABLE tasks ADD COLUMN height REAL NOT NULL DEFAULT 0')
  }
}

function rebuildTasks(db: Database.Database): void {
  const sized = taskColumns(db).has('width') && taskColumns(db).has('height')
  const sizeSql = sized ? 'width, height' : `${BRANCH_WIDTH}, 0`
  db.pragma('foreign_keys = OFF')
  const rebuild = db.transaction(() => {
    db.exec('DROP TABLE IF EXISTS tasks_next')
    db.exec(TASKS_NEXT)
    db.exec(
      `INSERT INTO tasks_next (
         id, text, done, dateCreated, dateCompleted, parentId, x, y, width, height, side, orderIndex,
         carriedFromId, chainId, droppedAt, projectId, projectHoldDismissed
       )
       SELECT id, text, done, dateCreated, dateCompleted, parentId, x, y, ${sizeSql}, side, orderIndex,
         NULL, id, NULL, NULL, 0
       FROM tasks`,
    )
    db.exec('DROP TABLE tasks')
    db.exec('ALTER TABLE tasks_next RENAME TO tasks')
    db.exec(TASKS_INDEXES)
    // This rebuild rewrites every chain key, so a skip recorded against an old key
    // would block the wrong day.
    db.exec('DELETE FROM carrySkips')
  })
  try {
    rebuild()
  } finally {
    db.pragma('foreign_keys = ON')
  }
}

function ensureCarryColumns(db: Database.Database): void {
  const columns = taskColumns(db)
  if (!columns.has('carriedFromId')) db.exec('ALTER TABLE tasks ADD COLUMN carriedFromId TEXT')
  if (!columns.has('droppedAt')) db.exec('ALTER TABLE tasks ADD COLUMN droppedAt TEXT')
  if (!columns.has('chainId')) db.exec("ALTER TABLE tasks ADD COLUMN chainId TEXT NOT NULL DEFAULT ''")
  const flagged = db.prepare(`SELECT 1 AS ok FROM settings WHERE key = 'carryChainBackfill'`).get()
  if (!flagged) {
    db.exec(`UPDATE tasks SET chainId = id WHERE chainId IS NULL OR chainId = ''`)
    db.prepare(`INSERT INTO settings (key, value) VALUES ('carryChainBackfill', '1')`).run()
  }
  db.exec(TASKS_INDEXES)
  db.exec(FILL_CHAIN)
}

function projectForeignKey(db: Database.Database): boolean {
  const keys = db.prepare('PRAGMA foreign_key_list(tasks)').all() as ForeignKeyRow[]
  return keys.some((key) => key.from === 'projectId')
}

function ensureProjectColumn(db: Database.Database): void {
  if (!taskColumns(db).has('projectId')) db.exec('ALTER TABLE tasks ADD COLUMN projectId TEXT')
  if (!taskColumns(db).has('projectHoldDismissed')) {
    db.exec('ALTER TABLE tasks ADD COLUMN projectHoldDismissed INTEGER NOT NULL DEFAULT 0')
  }
  db.exec(TASKS_PROJECT_INDEX)
  if (!projectForeignKey(db)) db.exec(CLEAR_PROJECT_ON_BRIEF_DELETE)
}

// A comment's project label is a label, not a link: an unlinked brief leaves the answer and its text
// exactly as they were, so the column carries no foreign key and nothing cascades into it.
function ensureCommentProjectColumns(db: Database.Database): void {
  const comments = new Set(
    (db.prepare('PRAGMA table_info(aiComments)').all() as { name: string }[]).map((column) => column.name),
  )
  if (!comments.has('projectId')) db.exec('ALTER TABLE aiComments ADD COLUMN projectId TEXT')
  if (!comments.has('projectPinned')) {
    db.exec('ALTER TABLE aiComments ADD COLUMN projectPinned INTEGER NOT NULL DEFAULT 0')
  }
}

function convertDoneToStatus(db: Database.Database): void {
  const columns = taskColumns(db)
  if (columns.has('status')) return
  if (!columns.has('done')) throw new Error('Missing task status column')
  db.pragma('foreign_keys = OFF')
  const rebuild = db.transaction(() => {
    db.exec('DROP TABLE IF EXISTS tasks_status_next')
    db.exec(TASKS_STATUS_NEXT)
    db.exec(
      `INSERT INTO tasks_status_next (
         id, text, status, dateCreated, dateCompleted, parentId, x, y, width, height, side, orderIndex,
         carriedFromId, chainId, droppedAt, projectId, projectHoldDismissed
       )
       SELECT id, text, CASE WHEN done = 1 THEN 'checked' ELSE 'unchecked' END,
         dateCreated, dateCompleted, parentId, x, y, width, height, side, orderIndex,
         carriedFromId, chainId, droppedAt, projectId, projectHoldDismissed
       FROM tasks`,
    )
    // SQLite refuses to drop a table another table's trigger body names, and ensureProjectColumn
    // installs that trigger for a projectId added by ALTER. It comes back after the rename, because
    // tasks_status_next declares projectId without a foreign key too.
    db.exec('DROP TRIGGER IF EXISTS tasks_clear_project_on_brief_delete')
    db.exec('DROP TABLE tasks')
    db.exec('ALTER TABLE tasks_status_next RENAME TO tasks')
    // The indexes and the chain trigger belonged to the dropped table, so they are rebuilt here.
    db.exec(TASKS_INDEXES)
    db.exec(TASKS_PROJECT_INDEX)
    db.exec(CLEAR_PROJECT_ON_BRIEF_DELETE)
    db.exec(FILL_CHAIN)
  })
  try {
    rebuild()
  } finally {
    db.pragma('foreign_keys = ON')
  }
}

function cleanupOrphans(db: Database.Database): boolean {
  const done = db.prepare(`SELECT value FROM settings WHERE key = 'orphanCleanup'`).get() as
    | { value: string }
    | undefined
  if (done) return true
  const cleanup = db.transaction(() => {
    const orphans = db
      .prepare(
        `SELECT id FROM tasks
         WHERE parentId IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM tasks AS parent WHERE parent.id = tasks.parentId)`,
      )
      .all() as { id: string }[]
    const remove = db.prepare('DELETE FROM tasks WHERE id = ?')
    for (const orphan of orphans) remove.run(orphan.id)
    db.prepare(`DELETE FROM aiComments WHERE taskId NOT IN (SELECT id FROM tasks)`).run()
    db.prepare(`DELETE FROM aiReplies WHERE commentId NOT IN (SELECT id FROM aiComments)`).run()
    db.prepare(`DELETE FROM mapPositions WHERE taskId NOT IN (SELECT id FROM tasks)`).run()
    db.prepare(`INSERT INTO settings (key, value) VALUES ('orphanCleanup', '1')`).run()
  })
  cleanup()
  return false
}

export function migrateTasks(db: Database.Database): void {
  const foreignStart = performance.now()
  const action = parentDeleteAction(db)
  tempMark('migrate-fk', { ms: tempMs(foreignStart), action: action ?? 'none' })
  if (action !== 'CASCADE') {
    const rebuildStart = performance.now()
    rebuildTasks(db)
    tempMark('migrate-rebuild', { ms: tempMs(rebuildStart) })
  } else {
    tempMark('migrate-rebuild-skipped')
  }
  const sizeStart = performance.now()
  ensureTaskSize(db)
  tempMark('migrate-size', { ms: tempMs(sizeStart) })
  const carryStart = performance.now()
  ensureCarryColumns(db)
  tempMark('migrate-carry', { ms: tempMs(carryStart) })
  const projectStart = performance.now()
  ensureProjectColumn(db)
  tempMark('migrate-project', { ms: tempMs(projectStart) })
  const commentProjectStart = performance.now()
  ensureCommentProjectColumns(db)
  tempMark('migrate-comment-project', { ms: tempMs(commentProjectStart) })
  const statusStart = performance.now()
  convertDoneToStatus(db)
  tempMark('migrate-status', { ms: tempMs(statusStart) })
  const statusIndexStart = performance.now()
  db.exec(TASKS_STATUS_INDEX)
  tempMark('migrate-status-index', { ms: tempMs(statusIndexStart) })
  const orphanStart = performance.now()
  const skipped = cleanupOrphans(db)
  tempMark('migrate-orphan', { ms: tempMs(orphanStart), skipped })
}
