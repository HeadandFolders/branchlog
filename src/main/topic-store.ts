import type Database from 'better-sqlite3'
import { normalizeTopicName, topicNameError, topicNameTaken } from '@shared/map-topics'
import type {
  Topic,
  TopicAssignInput,
  TopicColor,
  TopicCreateInput,
  TopicDismissInput,
  TopicDismissal,
  TopicPosition,
  TopicRenameInput,
  TopicState,
  TopicWriteResult,
} from '@shared/types'
import { getDatabase } from './database'

// One module owns topics, the chain assignments, the hub positions and the dismissed suggestions.
// Nothing else touches these tables.
interface TopicRow {
  id: string
  name: string
  color: TopicColor
  createdAt: string
}

interface LinkRow {
  chainId: string
  topicId: string
}

interface PositionRow {
  topicId: string
  x: number
  y: number
}

interface DismissalRow {
  chainId: string
  topicName: string
}

const TOPIC_LIST_SQL = 'SELECT id, name, color, createdAt FROM topics ORDER BY name COLLATE NOCASE, id'
// An assignment to a chain whose copies are all gone stays out of the read, so the map never draws
// a ghost edge; the row itself waits for the undo that may bring the chain back within the session.
const LINK_LIST_SQL = `SELECT ct.chainId, ct.topicId FROM chainTopics ct
  WHERE EXISTS (SELECT 1 FROM tasks t WHERE t.chainId = ct.chainId)
  ORDER BY ct.chainId`
const POSITION_LIST_SQL = 'SELECT topicId, x, y FROM topicPositions'

const INSERT_TOPIC_SQL = 'INSERT INTO topics (id, name, color, createdAt) VALUES (?, ?, ?, ?)'
const UPDATE_TOPIC_SQL = 'UPDATE topics SET name = ?, color = ? WHERE id = ?'
const DELETE_TOPIC_SQL = 'DELETE FROM topics WHERE id = ?'
const INSERT_LINK_SQL = `INSERT INTO chainTopics (chainId, topicId, createdAt) VALUES (?, ?, ?)
  ON CONFLICT(chainId) DO UPDATE SET topicId = excluded.topicId`
const DELETE_LINK_SQL = 'DELETE FROM chainTopics WHERE chainId = ?'
const UPSERT_POSITION_SQL = `INSERT INTO topicPositions (topicId, x, y) VALUES (?, ?, ?)
  ON CONFLICT(topicId) DO UPDATE SET x = excluded.x, y = excluded.y`
const DISMISSAL_LIST_SQL = 'SELECT chainId, topicName FROM topicDismissals ORDER BY chainId, topicName'
const UPSERT_DISMISSAL_SQL = `INSERT INTO topicDismissals (chainId, topicName, createdAt) VALUES (?, ?, ?)
  ON CONFLICT(chainId, topicName) DO UPDATE SET createdAt = excluded.createdAt`

function failed(message: string): TopicWriteResult {
  return { ok: false, state: null, message }
}

function readState(db: Database.Database = getDatabase()): TopicState {
  const topics = (db.prepare(TOPIC_LIST_SQL).all() as TopicRow[]).map((row) => ({
    id: row.id,
    name: row.name,
    color: row.color,
    createdAt: row.createdAt,
  }))
  const links = db.prepare(LINK_LIST_SQL).all() as LinkRow[]
  const positions = (db.prepare(POSITION_LIST_SQL).all() as PositionRow[]).map((row) => ({
    topicId: row.topicId,
    x: row.x,
    y: row.y,
  }))
  return { topics, links, positions }
}

function namesOf(state: TopicState, exceptId?: string): string[] {
  return state.topics.filter((topic) => topic.id !== exceptId).map((topic) => topic.name)
}

export function listTopicState(): TopicState {
  return readState()
}

export function topicErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Could not save that topic.'
}

export function createTopic(input: TopicCreateInput): TopicWriteResult {
  const name = input.name.trim()
  const invalid = topicNameError(name)
  if (invalid) return failed(invalid)
  const db = getDatabase()
  const state = readState(db)
  if (topicNameTaken(name, namesOf(state))) return failed(`A topic named "${name}" already exists.`)
  const topic: Topic = { id: input.id, name, color: input.color, createdAt: new Date().toISOString() }
  try {
    db.prepare(INSERT_TOPIC_SQL).run(topic.id, topic.name, topic.color, topic.createdAt)
  } catch {
    return failed(`A topic named "${name}" already exists.`)
  }
  return { ok: true, state: withTopic(state, topic), message: null }
}

function withTopic(state: TopicState, topic: Topic): TopicState {
  return { ...state, topics: [...state.topics, topic].sort(compareTopics) }
}

function compareTopics(a: Topic, b: Topic): number {
  return normalizeTopicName(a.name) === normalizeTopicName(b.name)
    ? a.id < b.id
      ? -1
      : 1
    : normalizeTopicName(a.name) < normalizeTopicName(b.name)
      ? -1
      : 1
}

export function renameTopic(input: TopicRenameInput): TopicWriteResult {
  const name = input.name.trim()
  const invalid = topicNameError(name)
  if (invalid) return failed(invalid)
  const db = getDatabase()
  const state = readState(db)
  if (!state.topics.some((topic) => topic.id === input.id)) return failed('No such topic.')
  if (topicNameTaken(name, namesOf(state, input.id))) return failed(`A topic named "${name}" already exists.`)
  try {
    const wrote = db.prepare(UPDATE_TOPIC_SQL).run(name, input.color, input.id)
    if (wrote.changes !== 1) return failed('No such topic.')
  } catch {
    return failed(`A topic named "${name}" already exists.`)
  }
  return { ok: true, state: readState(db), message: null }
}

// Deleting a topic unlinks its chains; the chains themselves and their copies are untouched.
export function deleteTopic(id: string): TopicWriteResult {
  const db = getDatabase()
  const state = readState(db)
  if (!state.topics.some((topic) => topic.id === id)) return failed('No such topic.')
  db.prepare(DELETE_TOPIC_SQL).run(id)
  return { ok: true, state: readState(db), message: null }
}

export function assignChain(input: TopicAssignInput): TopicWriteResult {
  const db = getDatabase()
  const state = readState(db)
  if (input.topicId !== null) {
    if (!state.topics.some((topic) => topic.id === input.topicId)) return failed('No such topic.')
    const holds = db.prepare('SELECT 1 AS ok FROM tasks WHERE chainId = ? LIMIT 1').get(input.chainId)
    if (!holds) return failed('That chain has no copies left.')
    db.prepare(INSERT_LINK_SQL).run(input.chainId, input.topicId, new Date().toISOString())
  } else {
    db.prepare(DELETE_LINK_SQL).run(input.chainId)
  }
  return { ok: true, state: readState(db), message: null }
}

// Undo replaces the whole small table set, so one step lands exactly the rows the user had.
export function replaceTopicState(state: TopicState): TopicWriteResult {
  const db = getDatabase()
  const write = db.transaction(() => {
    // Only the chains a read could have answered for. A chain whose last copy is gone keeps its row
    // for the delete undo that may bring it back, exactly as an ordinary write leaves it.
    db.exec('DELETE FROM chainTopics WHERE chainId IN (SELECT chainId FROM tasks)')
    db.exec('DELETE FROM topicPositions')
    db.exec('DELETE FROM topics')
    const insertPosition = db.prepare(UPSERT_POSITION_SQL)
    for (const topic of state.topics) {
      db.prepare(INSERT_TOPIC_SQL).run(topic.id, topic.name, topic.color, topic.createdAt)
      const point = state.positions.find((position) => position.topicId === topic.id)
      if (point) insertPosition.run(point.topicId, point.x, point.y)
    }
    const insertLink = db.prepare(INSERT_LINK_SQL)
    const chains = new Set<string>()
    for (const link of state.links) {
      if (chains.has(link.chainId)) continue
      chains.add(link.chainId)
      insertLink.run(link.chainId, link.topicId, new Date().toISOString())
    }
  })
  write()
  return { ok: true, state: readState(db), message: null }
}

export function saveTopicPositions(positions: readonly TopicPosition[]): void {
  if (positions.length === 0) return
  const db = getDatabase()
  const statement = db.prepare(UPSERT_POSITION_SQL)
  db.transaction(() => {
    for (const point of positions) statement.run(point.topicId, point.x, point.y)
  })()
}

/** The (chain, topic name) pairs the user has said no to. Keyed on the trimmed lowercase name. */
export function listTopicDismissals(): TopicDismissal[] {
  return getDatabase().prepare(DISMISSAL_LIST_SQL).all() as DismissalRow[]
}

export function dismissTopicSuggestion(input: TopicDismissInput): void {
  getDatabase()
    .prepare(UPSERT_DISMISSAL_SQL)
    .run(input.chainId, normalizeTopicName(input.topicName), new Date().toISOString())
}
