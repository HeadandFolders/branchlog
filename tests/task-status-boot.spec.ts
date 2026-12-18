import Database from 'better-sqlite3'
import { expect, test } from '@playwright/test'
import { applySchema } from '../src/main/schema.ts'

// What a notebook looks like the boot before the checkbox gained a third state: `tasks` still holds a
// 0/1 `done`. Nothing else needs to be here, because a failed statement inside SCHEMA used to abort
// the whole boot and leave every table declared after it uncreated.
const LEGACY_TASKS = `
CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  text TEXT NOT NULL DEFAULT '',
  done INTEGER NOT NULL DEFAULT 0 CHECK (done IN (0, 1)),
  dateCreated TEXT NOT NULL,
  dateCompleted TEXT,
  parentId TEXT REFERENCES tasks(id) ON DELETE CASCADE,
  x REAL NOT NULL DEFAULT 0,
  y REAL NOT NULL DEFAULT 0,
  width REAL NOT NULL DEFAULT 240,
  height REAL NOT NULL DEFAULT 0,
  side TEXT NOT NULL DEFAULT 'main' CHECK (side IN ('main', 'right')),
  orderIndex INTEGER NOT NULL DEFAULT 0,
  carriedFromId TEXT,
  chainId TEXT NOT NULL DEFAULT '',
  droppedAt TEXT
);
INSERT INTO tasks (id, text, done, dateCreated, dateCompleted, chainId)
  VALUES ('kept', 'a ticked row', 1, '2026-10-30', '2026-10-30', 'kept'),
         ('open', 'an empty box', 0, '2026-10-30', NULL, 'open');
`

const LEGACY_BRIEFS = `
CREATE TABLE aiBriefs (
  id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, filePath TEXT NOT NULL UNIQUE COLLATE NOCASE,
  summary TEXT NOT NULL DEFAULT '', contentHash TEXT NOT NULL, mtimeMs REAL NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  alwaysInclude INTEGER NOT NULL DEFAULT 0 CHECK (alwaysInclude IN (0, 1)),
  createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
);
INSERT INTO aiBriefs (id, name, filePath, contentHash, createdAt, updatedAt)
  VALUES ('b1', 'brief', '/tmp/brief.md', 'hash', '2026-10-30T10:00:00.000Z', '2026-10-30T10:00:00.000Z');
`

const CLEAR_ON_BRIEF_DELETE = `
CREATE TRIGGER tasks_clear_project_on_brief_delete
AFTER DELETE ON aiBriefs
BEGIN
  UPDATE tasks SET projectId = NULL WHERE projectId = OLD.id;
END;
`

/** A notebook that booted before the status column, with or without a project binding. */
function legacy(projectColumn: string, withTrigger: boolean): Database.Database {
  const db = new Database(':memory:')
  db.pragma('foreign_keys = ON')
  // The brief table comes first: a declared foreign key needs its parent to exist before a task row
  // is written, and this fixture is a notebook that already booted once with both tables in place.
  if (projectColumn !== '') db.exec(LEGACY_BRIEFS)
  const extra = projectColumn === '' ? '' : `,\n  ${projectColumn}`
  db.exec(LEGACY_TASKS.replace('droppedAt TEXT', `droppedAt TEXT${extra}`))
  if (projectColumn !== '') db.prepare(`UPDATE tasks SET projectId = 'b1' WHERE id = 'kept'`).run()
  if (withTrigger) db.exec(CLEAR_ON_BRIEF_DELETE)
  return db
}

function names(db: Database.Database, type: 'table' | 'index'): string[] {
  const rows = db.prepare('SELECT name FROM sqlite_master WHERE type = ?').all(type) as { name: string }[]
  return rows.map((row) => row.name)
}

test('a notebook written with the tick column boots to the whole schema', () => {
  const db = legacy('', false)
  try {
    applySchema(db)
    expect(db.prepare('SELECT id, status, dateCompleted FROM tasks ORDER BY id').all()).toEqual([
      { id: 'kept', status: 'checked', dateCompleted: '2026-10-30' },
      { id: 'open', status: 'unchecked', dateCompleted: null },
    ])
    const tables = names(db, 'table')
    for (const table of ['aiComments', 'aiReplies', 'dayNotes', 'images', 'carrySkips', 'mapPositions', 'topics']) {
      expect(tables).toContain(table)
    }
    expect(names(db, 'index')).toContain('idx_tasks_status')
    expect(db.pragma('foreign_key_check')).toEqual([])
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1)
  } finally {
    db.close()
  }
})

test('a fresh notebook gets the status index too', () => {
  const db = new Database(':memory:')
  db.pragma('foreign_keys = ON')
  try {
    applySchema(db)
    expect(names(db, 'index')).toContain('idx_tasks_status')
    db.prepare(
      "INSERT INTO tasks (id, text, status, dateCreated, orderIndex) VALUES ('t', 'parked', 'idea', '2026-11-15', 0)",
    ).run()
    expect(db.prepare("SELECT status FROM tasks WHERE id = 't'").get()).toEqual({ status: 'idea' })
  } finally {
    db.close()
  }
})

test('removing a brief still unbinds its rows after the status rebuild', () => {
  const altered = legacy('projectId TEXT', true)
  const declared = legacy('projectId TEXT REFERENCES aiBriefs(id) ON DELETE SET NULL', false)
  try {
    expect(() => applySchema(altered)).not.toThrow()
    expect(() => applySchema(declared)).not.toThrow()
    for (const db of [altered, declared]) {
      expect(db.prepare("SELECT projectId FROM tasks WHERE id = 'kept'").get()).toEqual({ projectId: 'b1' })
      db.prepare("DELETE FROM aiBriefs WHERE id = 'b1'").run()
      expect(db.prepare("SELECT projectId FROM tasks WHERE id = 'kept'").get()).toEqual({ projectId: null })
    }
  } finally {
    altered.close()
    declared.close()
  }
})

test('booting the same notebook twice keeps one index and every row', () => {
  const db = legacy('projectId TEXT', true)
  try {
    applySchema(db)
    const tasks = db.prepare('SELECT id, text, status, dateCompleted FROM tasks ORDER BY id').all()
    const comments = db.prepare('SELECT * FROM aiComments ORDER BY id').all()
    applySchema(db)
    applySchema(db)
    expect(db.prepare('SELECT id, text, status, dateCompleted FROM tasks ORDER BY id').all()).toEqual(tasks)
    expect(db.prepare('SELECT * FROM aiComments ORDER BY id').all()).toEqual(comments)
    expect(names(db, 'index').filter((name) => name === 'idx_tasks_status')).toEqual(['idx_tasks_status'])
    expect(db.pragma('foreign_key_check')).toEqual([])
  } finally {
    db.close()
  }
})
