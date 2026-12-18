import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'
import { expect, test } from '@playwright/test'
import { carryForward } from '../src/main/carry.ts'
import {
  closeDatabase,
  copyIdeaToToday,
  createTask,
  initDatabase,
  listActivityCounts,
  listIdeas,
  updateTask,
} from '../src/main/database.ts'
import { writeDayNote } from '../src/main/day-note.ts'
import { migrateTasks } from '../src/main/migrate.ts'
import { applySchema } from '../src/main/schema.ts'
import { removeTask, restoreRemovedOn } from '../src/main/task-delete.ts'
import { nextTaskStatus, statusFromDone } from '../src/shared/task-status.ts'

const savedNow = process.env.BRANCHLOG_NOW
const profiles: string[] = []
const legacy: { db: Database.Database; dir: string }[] = []

function at(iso: string): void {
  process.env.BRANCHLOG_NOW = iso
}

// The app's own boot, so every read here runs on the connection the page uses.
function notebook(now: string): Database.Database {
  const dir = mkdtempSync(path.join(tmpdir(), 'branchlog-idea-'))
  profiles.push(dir)
  at(`${now}T12:00:00`)
  return initDatabase(dir)
}

function columns(db: Database.Database): string[] {
  return (db.prepare('PRAGMA table_info(tasks)').all() as { name: string }[]).map((column) => column.name)
}

function row(id: string): { status: string; dateCompleted: string | null; parentId: string | null } {
  const db = getSaved()
  try {
    return db
      .prepare('SELECT status, dateCompleted, parentId FROM tasks WHERE id = ?')
      .get(id) as { status: string; dateCompleted: string | null; parentId: string | null }
  } finally {
    db.close()
  }
}

function getSaved(): Database.Database {
  const dir = profiles[profiles.length - 1]
  if (!dir) throw new Error('No notebook is open')
  const db = new Database(path.join(dir, 'branchlog.sqlite'))
  db.pragma('busy_timeout = 3000')
  return db
}

// A row the person parked: written on its own day, then moved to the apple state by the box.
function parked(dateCreated: string, text: string): string {
  const created = createTask({ id: randomUUID(), dateCreated, text, afterId: null })
  return updateTask({ id: created.id, status: 'idea' }).id
}

test.afterEach(() => {
  if (savedNow === undefined) delete process.env.BRANCHLOG_NOW
  else process.env.BRANCHLOG_NOW = savedNow
  closeDatabase()
  for (const item of legacy.splice(0, legacy.length)) {
    item.db.close()
    rmSync(item.dir, { recursive: true, force: true })
  }
  for (const dir of profiles.splice(0, profiles.length)) rmSync(dir, { recursive: true, force: true })
})

test('the box walks unchecked, checked, idea and back to unchecked', () => {
  expect(nextTaskStatus('unchecked')).toBe('checked')
  expect(nextTaskStatus('checked')).toBe('idea')
  expect(nextTaskStatus('idea')).toBe('unchecked')
  expect(statusFromDone(true)).toBe('checked')
  expect(statusFromDone(false)).toBe('unchecked')
})

test('a notebook written with the tick column arrives as the three states', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'branchlog-idea-legacy-'))
  const db = new Database(path.join(dir, 'branchlog.sqlite'))
  legacy.push({ db, dir })
  db.pragma('foreign_keys = ON')
  db.exec(`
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
      orderIndex INTEGER NOT NULL DEFAULT 0
    );
  `)
  db.prepare(
    `INSERT INTO tasks (id, text, done, dateCreated, dateCompleted)
     VALUES ('kept', 'a ticked row', 1, '2026-10-30', '2026-10-30'),
            ('open', 'an empty box', 0, '2026-10-30', NULL)`,
  ).run()
  applySchema(db)
  migrateTasks(db)

  expect(db.prepare('SELECT id, status, dateCompleted FROM tasks ORDER BY id').all()).toEqual([
    { id: 'kept', status: 'checked', dateCompleted: '2026-10-30' },
    { id: 'open', status: 'unchecked', dateCompleted: null },
  ])
  expect(columns(db)).toContain('status')
  expect(columns(db)).not.toContain('done')
})

test('an idea never carries, and a copy parked as an idea ends its chain', () => {
  const db = notebook('2026-11-01')
  parked('2026-11-01', 'parked')
  createTask({ id: randomUUID(), dateCreated: '2026-11-01', text: 'still to do', afterId: null })

  at('2026-11-02T12:00:00')
  const carried = carryForward(db).tasks
  expect(carried.map((task) => task.text)).toEqual(['still to do'])

  const copy = carried[0]
  if (!copy) throw new Error('The open row did not carry')
  updateTask({ id: copy.id, status: 'idea' })
  at('2026-11-03T12:00:00')
  expect(carryForward(db).tasks).toEqual([])
})

test('the activity calendar counts a checked task and never an idea', () => {
  notebook('2026-11-04')
  parked('2026-11-04', 'an idea is not a finished day')
  const finished = createTask({ id: randomUUID(), dateCreated: '2026-11-04', text: 'finished today', afterId: null })
  updateTask({ id: finished.id, status: 'checked' })

  expect(listActivityCounts()).toEqual([{ date: '2026-11-04', count: 1 }])
})

test('the backlog holds every idea in the notebook, newest first, with the note under its date', () => {
  notebook('2026-11-02')
  const newest = parked('2026-11-02', 'a theme for the winter page')
  writeDayNote('2026-11-02', 'parked here while the printer is out')
  parked('2026-11-01', 'an older one')
  createTask({ id: randomUUID(), dateCreated: '2026-11-02', text: 'not an idea', afterId: null })

  const entries = listIdeas()
  expect(entries.map((entry) => entry.text)).toEqual(['a theme for the winter page', 'an older one'])
  expect(entries[0]).toEqual({
    id: newest,
    text: 'a theme for the winter page',
    dateCreated: '2026-11-02',
    projectId: null,
    contextNote: 'parked here while the printer is out',
  })
  expect(entries[1]?.contextNote).toBe('')
})

test('copying an idea onto today leaves it parked and links the copy as a branch', () => {
  notebook('2026-11-05')
  const ideaId = parked('2026-11-05', 'a map of every backup this machine holds')
  const text = 'a map of every backup this machine holds'
  const first = copyIdeaToToday({ id: randomUUID(), parentId: ideaId, text, afterId: null }).task
  const second = copyIdeaToToday({ id: randomUUID(), parentId: ideaId, text, afterId: first.id }).task

  expect(first).toMatchObject({
    status: 'unchecked',
    dateCreated: '2026-11-05',
    dateCompleted: null,
    parentId: ideaId,
    side: 'main',
    orderIndex: 0,
    carriedFromId: null,
  })
  expect(first.chainId).toBe(first.id)
  expect(second.orderIndex).toBe(1)
  expect(row(ideaId)).toEqual({ status: 'idea', dateCompleted: null, parentId: null })
  expect(listIdeas().map((entry) => entry.id)).toEqual([ideaId])
})

test('deleting an idea keeps today’s copy and drops only the link, and the undo re-links it', () => {
  const db = notebook('2026-11-06')
  const ideaId = parked('2026-11-06', 'rewrite the importer')
  const copy = copyIdeaToToday({
    id: randomUUID(),
    parentId: ideaId,
    text: 'rewrite the importer',
    afterId: null,
  }).task

  const removal = removeTask(db, ideaId)

  expect(removal.removed.tasks.map((task) => task.id)).toEqual([ideaId])
  expect(removal.removed.parentLinks).toEqual([{ id: copy.id, parentId: ideaId }])
  expect(row(copy.id)).toEqual({ status: 'unchecked', dateCompleted: null, parentId: null })

  restoreRemovedOn(db, removal.removed)

  expect(row(copy.id)?.parentId).toBe(ideaId)
  expect(row(ideaId)).toEqual({ status: 'idea', dateCompleted: null, parentId: null })
})

test('a branch made on the idea’s own day still goes with it', () => {
  const db = notebook('2026-11-07')
  const ideaId = parked('2026-11-07', 'sort the photo folder')
  const branchId = randomUUID()
  db.prepare(
    `INSERT INTO tasks (id, text, status, dateCreated, side, orderIndex, parentId, chainId)
     VALUES (?, 'and a step under it', 'unchecked', '2026-11-07', 'right', 0, ?, ?)`,
  ).run(branchId, ideaId, branchId)

  removeTask(db, ideaId)

  expect(db.prepare('SELECT COUNT(*) AS n FROM tasks').get()).toEqual({ n: 0 })
})
