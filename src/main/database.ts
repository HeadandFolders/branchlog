import { mkdirSync } from 'node:fs'
import path from 'node:path'
import Database from 'better-sqlite3'
import { tempMark, tempMeasuring, tempMs } from '../shared/temp-timing.ts'
import { BRANCH_WIDTH } from '../shared/branch-size.ts'
import { localDateKey } from '../shared/dates.ts'
import type {
  ActivityCount,
  Continuation,
  CopyIdeaInput,
  CreateBranchInput,
  CreateTaskInput,
  IdeaEntry,
  Task,
  UpdateTaskInput,
} from '@shared/types'
import { applySchema } from './schema.ts'
import { mapTask, TASK_COLUMNS, type TaskRow } from './task-row.ts'
import { resolveProject } from './project-ref.ts'

let database: Database.Database | null = null

export function initDatabase(userData: string): Database.Database {
  if (database) return database
  const started = performance.now()
  const mkdirStart = performance.now()
  mkdirSync(userData, { recursive: true })
  tempMark('db-mkdir', { ms: tempMs(mkdirStart) })
  const dbPath = path.join(userData, 'branchlog.sqlite')
  const openStart = performance.now()
  const next = new Database(dbPath)
  tempMark('db-open', { ms: tempMs(openStart) })
  const journalStart = performance.now()
  next.pragma('journal_mode = WAL')
  tempMark('db-pragma-journal', { ms: tempMs(journalStart) })
  const foreignStart = performance.now()
  next.pragma('foreign_keys = ON')
  tempMark('db-pragma-foreign-keys', { ms: tempMs(foreignStart) })
  const busyStart = performance.now()
  next.pragma('busy_timeout = 2000')
  tempMark('db-pragma-busy', { ms: tempMs(busyStart) })
  applySchema(next, (step, ms) => tempMark(`db-${step}`, { ms }))
  if (tempMeasuring()) {
    tempMark('db-pragma-values', {
      journal: String(next.pragma('journal_mode', { simple: true })),
      synchronous: Number(next.pragma('synchronous', { simple: true })),
      foreignKeys: Number(next.pragma('foreign_keys', { simple: true })),
      busyTimeout: Number(next.pragma('busy_timeout', { simple: true })),
    })
  }
  database = next
  tempMark('db-init-total', { ms: tempMs(started) })
  console.log(`Branchlog database: ${dbPath}`)
  return next
}

export function getDatabase(): Database.Database {
  if (!database) throw new Error('Database is not ready')
  return database
}

export function closeDatabase(): void {
  if (!database) return
  database.close()
  database = null
}

export function getTask(id: string): Task | undefined {
  const row = getDatabase()
    .prepare(`SELECT ${TASK_COLUMNS} FROM tasks WHERE id = ?`)
    .get(id) as TaskRow | undefined
  return row ? mapTask(row) : undefined
}

export function listTasksByDate(dateCreated: string): Task[] {
  const rows = getDatabase()
    .prepare(
      `SELECT ${TASK_COLUMNS}
       FROM tasks
       WHERE dateCreated = ?
       ORDER BY CASE side WHEN 'main' THEN 0 ELSE 1 END, orderIndex ASC, rowid ASC`,
    )
    .all(dateCreated) as TaskRow[]
  return rows.map(mapTask)
}

export function createTask(input: CreateTaskInput): Task {
  const db = getDatabase()
  const insert = db.transaction((task: CreateTaskInput): Task => {
    let orderIndex = 0
    if (task.afterId) {
      const after = db
        .prepare(
          `SELECT orderIndex FROM tasks
           WHERE id = ? AND dateCreated = ? AND side = 'main'`,
        )
        .get(task.afterId, task.dateCreated) as { orderIndex: number } | undefined
      if (!after) throw new Error('Invalid task')
      orderIndex = after.orderIndex + 1
      db.prepare(
        `UPDATE tasks SET orderIndex = orderIndex + 1
         WHERE dateCreated = ? AND side = 'main' AND orderIndex >= ?`,
      ).run(task.dateCreated, orderIndex)
    } else {
      const row = db
        .prepare(
          `SELECT COALESCE(MAX(orderIndex), -1) AS maxIndex
           FROM tasks WHERE dateCreated = ? AND side = 'main'`,
        )
        .get(task.dateCreated) as { maxIndex: number }
      orderIndex = row.maxIndex + 1
    }

    const project = resolveProject(db, task.projectId)
    db.prepare(
      `INSERT INTO tasks (
         id, text, status, dateCreated, dateCompleted, parentId, x, y, width, height, side, orderIndex,
         carriedFromId, chainId, droppedAt, projectId
       ) VALUES (?, ?, 'unchecked', ?, NULL, NULL, 0, 0, ?, 0, 'main', ?, NULL, ?, NULL, ?)`,
    ).run(task.id, task.text, task.dateCreated, BRANCH_WIDTH, orderIndex, task.id, project)

    return {
      id: task.id,
      text: task.text,
      status: 'unchecked',
      done: false,
      dateCreated: task.dateCreated,
      dateCompleted: null,
      parentId: null,
      x: 0,
      y: 0,
      width: BRANCH_WIDTH,
      height: 0,
      side: 'main',
      orderIndex,
      carriedFromId: null,
      chainId: task.id,
      droppedAt: null,
      projectId: project,
      projectHoldDismissed: false,
    }
  })

  try {
    return insert(input)
  } catch (error) {
    if (isConstraint(error)) throw new Error('Invalid task')
    throw error
  }
}

export function createBranch(input: CreateBranchInput): Task {
  const db = getDatabase()
  const insert = db.transaction((branch: CreateBranchInput): Task => {
    const parent = db
      .prepare(`SELECT id, dateCreated FROM tasks WHERE id = ?`)
      .get(branch.parentId) as { id: string; dateCreated: string } | undefined
    if (!parent || parent.id === branch.id) throw new Error('Invalid task')

    const row = db
      .prepare(
        `SELECT COALESCE(MAX(orderIndex), -1) AS maxIndex
         FROM tasks WHERE dateCreated = ? AND side = 'right'`,
      )
      .get(parent.dateCreated) as { maxIndex: number }
    const orderIndex = row.maxIndex + 1

    const project = resolveProject(db, branch.projectId)
    db.prepare(
      `INSERT INTO tasks (
         id, text, status, dateCreated, dateCompleted, parentId, x, y, width, height, side, orderIndex,
         carriedFromId, chainId, droppedAt, projectId
       ) VALUES (?, ?, 'unchecked', ?, NULL, ?, ?, ?, ?, 0, 'right', ?, NULL, ?, NULL, ?)`,
    ).run(
      branch.id,
      branch.text,
      parent.dateCreated,
      parent.id,
      branch.x,
      branch.y,
      BRANCH_WIDTH,
      orderIndex,
      branch.id,
      project,
    )

    return {
      id: branch.id,
      text: branch.text,
      status: 'unchecked',
      done: false,
      dateCreated: parent.dateCreated,
      dateCompleted: null,
      parentId: parent.id,
      x: branch.x,
      y: branch.y,
      width: BRANCH_WIDTH,
      height: 0,
      side: 'right',
      orderIndex,
      carriedFromId: null,
      chainId: branch.id,
      droppedAt: null,
      projectId: project,
      projectHoldDismissed: false,
    }
  })

  try {
    return insert(input)
  } catch (error) {
    if (isConstraint(error)) throw new Error('Invalid task')
    throw error
  }
}

export function updateTask(input: UpdateTaskInput): Task {
  const db = getDatabase()
  const existing = db
    .prepare(
      `SELECT ${TASK_COLUMNS}
       FROM tasks WHERE id = ?`,
    )
    .get(input.id) as TaskRow | undefined
  if (!existing) throw new Error('Invalid task')

  const hasText = input.text !== undefined
  const hasStatus = input.status !== undefined
  const hasX = input.x !== undefined
  const hasY = input.y !== undefined
  const hasWidth = input.width !== undefined
  const hasHeight = input.height !== undefined
  const hasProject = input.projectId !== undefined
  const hasDismissed = input.projectHoldDismissed !== undefined
  const today = localDateKey()
  const result = db
    .prepare(
      `UPDATE tasks SET
         text = CASE WHEN @hasText = 1 THEN @text ELSE text END,
         status = CASE WHEN @hasStatus = 1 THEN @status ELSE status END,
         x = CASE WHEN @hasX = 1 THEN @x ELSE x END,
         y = CASE WHEN @hasY = 1 THEN @y ELSE y END,
         width = CASE WHEN @hasWidth = 1 THEN @width ELSE width END,
         height = CASE WHEN @hasHeight = 1 THEN @height ELSE height END,
         projectId = CASE
           WHEN @hasProject = 0 THEN projectId
           ELSE (SELECT id FROM aiBriefs WHERE id = @project)
         END,
         projectHoldDismissed = CASE
           WHEN @hasDismissed = 0 THEN projectHoldDismissed
           ELSE @dismissed
         END,
         dateCompleted = CASE
           WHEN @hasStatus = 0 THEN dateCompleted
           WHEN @status = 'checked' THEN @today
           ELSE NULL
         END
       WHERE id = @id`,
    )
    .run({
      id: input.id,
      hasText: hasText ? 1 : 0,
      text: input.text ?? '',
      hasStatus: hasStatus ? 1 : 0,
      status: input.status ?? 'unchecked',
      hasX: hasX ? 1 : 0,
      x: input.x ?? 0,
      hasY: hasY ? 1 : 0,
      y: input.y ?? 0,
      hasWidth: hasWidth ? 1 : 0,
      width: input.width ?? 0,
      hasHeight: hasHeight ? 1 : 0,
      height: input.height ?? 0,
      hasProject: hasProject ? 1 : 0,
      project: input.projectId ?? null,
      hasDismissed: hasDismissed ? 1 : 0,
      dismissed: input.projectHoldDismissed ? 1 : 0,
      today,
    })

  if (result.changes !== 1) throw new Error('Invalid task')

  const updated = db
    .prepare(
      `SELECT ${TASK_COLUMNS}
       FROM tasks WHERE id = ?`,
    )
    .get(input.id) as TaskRow | undefined
  if (!updated) throw new Error('Invalid task')
  return mapTask(updated)
}

export function listActivityCounts(): ActivityCount[] {
  const rows = getDatabase()
    .prepare(
      `SELECT dateCompleted AS date, COUNT(*) AS count
       FROM tasks
       WHERE dateCompleted IS NOT NULL
         AND status = 'checked'
       GROUP BY dateCompleted`,
    )
    .all() as ActivityCount[]
  return rows
}

// The backlog is a read over the whole notebook, not one day: an idea stays where it was parked and
// never carries, so the panel has to reach every date. The day's note comes along as the context the
// person wrote under that date, which is the only note this app has.
export function listIdeas(): IdeaEntry[] {
  const rows = getDatabase()
    .prepare(
      `SELECT t.id AS id,
              t.text AS text,
              t.dateCreated AS dateCreated,
              t.projectId AS projectId,
              COALESCE(TRIM(n.text), '') AS contextNote
       FROM tasks AS t
       LEFT JOIN dayNotes AS n ON n.dateKey = t.dateCreated
       WHERE t.status = 'idea'
       ORDER BY t.dateCreated DESC,
                CASE t.side WHEN 'main' THEN 0 ELSE 1 END,
                t.orderIndex ASC,
                t.rowid ASC`,
    )
    .all() as IdeaEntry[]
  return rows
}

// Dragging an idea onto today copies it: a new unchecked row on today that names the idea as its
// parent, exactly the shape a cross-day branch already has. The idea itself is not touched, so the
// same idea can be dropped as many times as the person likes.
export function copyIdeaToToday(input: CopyIdeaInput): { task: Task; continuation: Continuation } {
  const db = getDatabase()
  const insert = db.transaction((copy: CopyIdeaInput) => {
    const today = localDateKey()
    const parent = db
      .prepare(`SELECT id, dateCreated, projectId FROM tasks WHERE id = ? AND status = 'idea'`)
      .get(copy.parentId) as { id: string; dateCreated: string; projectId: string | null } | undefined
    if (!parent || parent.id === copy.id) throw new Error('Invalid task')

    let orderIndex = 0
    if (copy.afterId) {
      const after = db
        .prepare(`SELECT orderIndex FROM tasks WHERE id = ? AND dateCreated = ? AND side = 'main'`)
        .get(copy.afterId, today) as { orderIndex: number } | undefined
      if (!after) throw new Error('Invalid task')
      orderIndex = after.orderIndex + 1
      db.prepare(
        `UPDATE tasks SET orderIndex = orderIndex + 1
         WHERE dateCreated = ? AND side = 'main' AND orderIndex >= ?`,
      ).run(today, orderIndex)
    } else {
      const row = db
        .prepare(`SELECT COALESCE(MAX(orderIndex), -1) AS maxIndex FROM tasks WHERE dateCreated = ? AND side = 'main'`)
        .get(today) as { maxIndex: number }
      orderIndex = row.maxIndex + 1
    }

    db.prepare(
      `INSERT INTO tasks (
         id, text, status, dateCreated, dateCompleted, parentId, x, y, width, height, side, orderIndex,
         carriedFromId, chainId, droppedAt, projectId
       ) VALUES (?, ?, 'unchecked', ?, NULL, ?, 0, 0, ?, 0, 'main', ?, NULL, ?, NULL, ?)`,
    ).run(copy.id, copy.text, today, parent.id, BRANCH_WIDTH, orderIndex, copy.id, parent.projectId)

    const task: Task = {
      id: copy.id,
      text: copy.text,
      status: 'unchecked',
      done: false,
      dateCreated: today,
      dateCompleted: null,
      parentId: parent.id,
      x: 0,
      y: 0,
      width: BRANCH_WIDTH,
      height: 0,
      side: 'main',
      orderIndex,
      carriedFromId: null,
      chainId: copy.id,
      droppedAt: null,
      projectId: parent.projectId,
      projectHoldDismissed: false,
    }
    return {
      task,
      continuation: {
        taskId: task.id,
        parentId: parent.id,
        parentText: copy.text,
        parentDate: parent.dateCreated,
      },
    }
  })

  try {
    return insert(input)
  } catch (error) {
    if (isConstraint(error)) throw new Error('Invalid task')
    throw error
  }
}

function isConstraint(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string' &&
    error.code.startsWith('SQLITE_CONSTRAINT')
  )
}
