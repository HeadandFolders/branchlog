import Database from 'better-sqlite3'
import { BRANCH_WIDTH } from '../shared/branch-size.ts'
import { migrateAi } from './migrate-ai.ts'
import { migrateImages } from './migrate-images.ts'
import { migrateTasks } from './migrate.ts'
import { pruneTopicLinks } from './topic-chain.ts'

export const TOPIC_TABLES = `
CREATE TABLE IF NOT EXISTS topics (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT 'accent-dot'
    CHECK (color IN ('accent-dot', 'carried', 'edge-ai', 'finished-later', 'dropped')),
  createdAt TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_topics_name ON topics(name COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS chainTopics (
  chainId TEXT PRIMARY KEY,
  topicId TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  createdAt TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chain_topics_topic ON chainTopics(topicId);

CREATE TABLE IF NOT EXISTS topicPositions (
  topicId TEXT PRIMARY KEY REFERENCES topics(id) ON DELETE CASCADE,
  x REAL NOT NULL,
  y REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS topicDismissals (
  chainId TEXT NOT NULL,
  topicName TEXT NOT NULL,
  createdAt TEXT NOT NULL,
  PRIMARY KEY (chainId, topicName)
);
`

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  text TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'unchecked'
    CHECK (status IN ('unchecked', 'checked', 'idea')),
  dateCreated TEXT NOT NULL,
  dateCompleted TEXT,
  parentId TEXT REFERENCES tasks(id) ON DELETE CASCADE,
  x REAL NOT NULL DEFAULT 0,
  y REAL NOT NULL DEFAULT 0,
  width REAL NOT NULL DEFAULT ${BRANCH_WIDTH},
  height REAL NOT NULL DEFAULT 0,
  side TEXT NOT NULL DEFAULT 'main' CHECK (side IN ('main', 'right')),
  orderIndex INTEGER NOT NULL DEFAULT 0,
  carriedFromId TEXT,
  chainId TEXT NOT NULL DEFAULT '',
  droppedAt TEXT,
  projectId TEXT REFERENCES aiBriefs(id) ON DELETE SET NULL,
  projectHoldDismissed INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_tasks_date ON tasks(dateCreated, side, orderIndex);
CREATE INDEX IF NOT EXISTS idx_tasks_parent ON tasks(parentId);
CREATE INDEX IF NOT EXISTS idx_tasks_completed ON tasks(dateCompleted);
-- idx_tasks_status is not declared here: CREATE TABLE IF NOT EXISTS leaves an old tasks table alone,
-- and an index on a column migrateTasks has not added yet aborts the whole boot. migrate.ts adds it.

CREATE TABLE IF NOT EXISTS aiComments (
  id TEXT PRIMARY KEY,
  taskId TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  side TEXT NOT NULL DEFAULT 'left' CHECK (side IN ('left', 'right')),
  type TEXT NOT NULL DEFAULT 'remark' CHECK (type IN ('question', 'remark', 'correction')),
  text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  keptRanges TEXT NOT NULL DEFAULT '[]',
  x REAL NOT NULL DEFAULT 0,
  y REAL NOT NULL DEFAULT 0,
  createdAt TEXT NOT NULL,
  projectId TEXT,
  projectPinned INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_ai_comments_task ON aiComments(taskId);

CREATE TABLE IF NOT EXISTS aiReplies (
  id TEXT PRIMARY KEY,
  commentId TEXT NOT NULL REFERENCES aiComments(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'ai')),
  text TEXT NOT NULL,
  keptRanges TEXT NOT NULL DEFAULT '[]',
  createdAt TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ai_replies_comment ON aiReplies(commentId);

CREATE TABLE IF NOT EXISTS aiBriefs (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  filePath TEXT NOT NULL UNIQUE COLLATE NOCASE,
  summary TEXT NOT NULL DEFAULT '',
  contentHash TEXT NOT NULL,
  mtimeMs REAL NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  alwaysInclude INTEGER NOT NULL DEFAULT 0 CHECK (alwaysInclude IN (0, 1)),
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ai_briefs_include ON aiBriefs(enabled, alwaysInclude);

CREATE TABLE IF NOT EXISTS dayNotes (
  dateKey TEXT PRIMARY KEY,
  text TEXT NOT NULL DEFAULT '',
  updatedAt TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS images (
  id TEXT PRIMARY KEY,
  dateKey TEXT NOT NULL,
  fileName TEXT NOT NULL,
  x REAL NOT NULL DEFAULT 0,
  y REAL NOT NULL DEFAULT 0,
  width REAL NOT NULL,
  height REAL NOT NULL,
  cropLeft REAL NOT NULL DEFAULT 0,
  cropTop REAL NOT NULL DEFAULT 0,
  cropRight REAL NOT NULL DEFAULT 0,
  cropBottom REAL NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_images_date ON images(dateKey);

CREATE TABLE IF NOT EXISTS carrySkips (
  chainId TEXT NOT NULL,
  dateKey TEXT NOT NULL,
  createdAt TEXT NOT NULL,
  UNIQUE (chainId, dateKey)
);

CREATE INDEX IF NOT EXISTS idx_carry_skips_chain ON carrySkips(chainId);

CREATE TABLE IF NOT EXISTS mapPositions (
  taskId TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
  x REAL NOT NULL,
  y REAL NOT NULL
);

${TOPIC_TABLES}

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`

export function applySchema(db: Database.Database, timed?: (step: string, ms: number) => void): void {
  const step = (name: string, run: () => void): void => {
    const started = performance.now()
    run()
    timed?.(name, Math.round((performance.now() - started) * 100) / 100)
  }
  step('schema', () => db.exec(SCHEMA))
  step('migrate', () => migrateTasks(db))
  step('migrate-ai', () => migrateAi(db))
  step('migrate-images', () => migrateImages(db))
  // Undo is gone with the last session, so an assignment no copy can answer to never comes back.
  step('topics-prune', () => pruneTopicLinks(db))
}
