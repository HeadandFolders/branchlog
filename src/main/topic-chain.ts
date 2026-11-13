import type Database from 'better-sqlite3'

/**
 * chainTopics and topicDismissals are both keyed by a chain's key, and that key is the id of
 * whichever copy still leads the chain. These moves keep the row attached to the chain itself rather
 * than to a copy that has gone away. Like the carry and map-position writes in the same transaction,
 * this reaches into another table directly so one delete stays one step.
 */
export function moveTopicKeys(db: Database.Database, from: string, to: string): void {
  if (from === to) return
  db.prepare(
    `INSERT OR IGNORE INTO chainTopics (chainId, topicId, createdAt)
     SELECT ?, topicId, createdAt FROM chainTopics WHERE chainId = ?`,
  ).run(to, from)
  db.prepare('DELETE FROM chainTopics WHERE chainId = ?').run(from)
  db.prepare(
    `INSERT OR IGNORE INTO topicDismissals (chainId, topicName, createdAt)
     SELECT ?, topicName, createdAt FROM topicDismissals WHERE chainId = ?`,
  ).run(to, from)
  db.prepare('DELETE FROM topicDismissals WHERE chainId = ?').run(from)
}

/** A chain whose last copy is gone has nothing left to assign and nothing left to be asked about. */
export function pruneTopicLinks(db: Database.Database): void {
  db.prepare('DELETE FROM chainTopics WHERE chainId NOT IN (SELECT chainId FROM tasks)').run()
  db.prepare('DELETE FROM topicDismissals WHERE chainId NOT IN (SELECT chainId FROM tasks)').run()
}
