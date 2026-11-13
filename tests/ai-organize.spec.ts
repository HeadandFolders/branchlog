import { randomUUID } from 'node:crypto'
import path from 'node:path'
import Database from 'better-sqlite3'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { closeApp, launchApp, modifier } from './launch'
import { chatPosts, enableAi } from './ai-helpers'
import { startMockLmStudio, type MockLmStudio } from './mock-lm-studio'

const day1Key = '2026-11-01'
const day2Key = '2026-11-02'
const day4Key = '2026-11-04'
const day4iso = '2026-11-04T12:00:00'

// The main process reads a task id only from a UUID, so a hand-seeded row has to carry one too.
const MILK_D1 = randomUUID()
const MILK_D2 = randomUUID()
const MILK_D4 = randomUUID()
const EGGS = randomUUID()
const BREAD = randomUUID()
const GROCERIES_ID = randomUUID()

// Milk is one chain carried over three days, Eggs branches from it and Bread branches from Eggs, so the
// notebook has three collapsed chains and a batch numbers them by their first date.
const SEEDS = [
  { id: MILK_D1, text: 'Milk', dateCreated: day1Key, parentId: null, carriedFromId: null, chainId: MILK_D1 },
  { id: MILK_D2, text: 'Milk', dateCreated: day2Key, parentId: null, carriedFromId: MILK_D1, chainId: MILK_D1 },
  { id: MILK_D4, text: 'Milk', dateCreated: day4Key, parentId: null, carriedFromId: MILK_D2, chainId: MILK_D1 },
  { id: EGGS, text: 'Eggs', dateCreated: day2Key, parentId: MILK_D1, carriedFromId: null, chainId: EGGS },
  { id: BREAD, text: 'Bread', dateCreated: day4Key, parentId: EGGS, carriedFromId: null, chainId: BREAD },
]

const CHAIN_NAMES: Record<string, string> = { [MILK_D1]: 'Milk', [EGGS]: 'Eggs', [BREAD]: 'Bread' }

interface Opened {
  app: ElectronApplication
  page: Page
  userData: string
}

function withDb<T>(userData: string, run: (db: Database.Database) => T): T {
  const db = new Database(path.join(userData, 'branchlog.sqlite'))
  db.pragma('busy_timeout = 3000')
  try {
    return run(db)
  } finally {
    db.close()
  }
}

function topicRows(userData: string): string[] {
  return withDb(userData, (db) =>
    (db.prepare(`SELECT name FROM topics ORDER BY name COLLATE NOCASE`).all() as { name: string }[]).map(
      (row) => row.name,
    ),
  )
}

// A chain id is a uuid, so a filing reads as "what the person sees -> what it was filed under".
function filingRows(userData: string): string[] {
  return withDb(userData, (db) =>
    (
      db
        .prepare(`SELECT c.chainId AS chainId, t.name AS name FROM chainTopics c JOIN topics t ON t.id = c.topicId`)
        .all() as { chainId: string; name: string }[]
    )
      .map((row) => `${CHAIN_NAMES[row.chainId] ?? row.chainId} -> ${row.name}`)
      .sort(),
  )
}

function dismissalRows(userData: string): string[] {
  return withDb(userData, (db) =>
    (db.prepare(`SELECT chainId, topicName FROM topicDismissals ORDER BY chainId`).all() as {
      chainId: string
      topicName: string
    }[]).map((row) => `${CHAIN_NAMES[row.chainId] ?? row.chainId} -> ${row.topicName}`),
  )
}

// The rows have to be in place before the app reads them, so the notebook is written between two launches.
async function seedNotebook(
  opened: { app: ElectronApplication; userData: string },
  extra?: (db: Database.Database) => void,
): Promise<Opened> {
  await closeApp(opened.app, opened.userData, true)
  withDb(opened.userData, (db) => {
    db.prepare(
      `INSERT INTO settings (key, value) VALUES ('autoCarry', '0')
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    ).run()
    const insert = db.prepare(
      `INSERT INTO tasks (id, text, dateCreated, parentId, carriedFromId, chainId, orderIndex)
       VALUES (?, ?, ?, ?, ?, ?, 0)`,
    )
    for (const seed of SEEDS) {
      insert.run(seed.id, seed.text, seed.dateCreated, seed.parentId, seed.carriedFromId, seed.chainId)
    }
    extra?.(db)
  })
  return launchApp(opened.userData, { env: { BRANCHLOG_NOW: day4iso } })
}

// Bread stands in as a chain the person filed by hand, so its name never reaches the batch.
function fileBread(db: Database.Database): void {
  db.prepare(`INSERT INTO topics (id, name, color, createdAt) VALUES (?, 'Groceries', 'accent-dot', ?)`).run(
    GROCERIES_ID,
    `${day1Key}T09:00:00.000Z`,
  )
  db.prepare(`INSERT INTO chainTopics (chainId, topicId, createdAt) VALUES (?, ?, ?)`).run(
    BREAD,
    GROCERIES_ID,
    `${day1Key}T09:00:00.000Z`,
  )
}

function mapRoot(page: Page) {
  return page.locator('.map-canvas')
}

async function waitForMapSettled(page: Page): Promise<void> {
  let last = ''
  await expect
    .poll(async () => {
      const boxes = await page.evaluate(() => {
        const found: string[] = []
        for (const element of document.querySelectorAll<HTMLElement>('.map-canvas .react-flow__node[data-id]')) {
          const rect = element.getBoundingClientRect()
          found.push(`${element.dataset.id}:${rect.x.toFixed(1)},${rect.y.toFixed(1)}`)
        }
        return found.sort().join('|')
      })
      const settled = last !== '' && boxes === last
      last = boxes
      return settled ? 'settled' : 'moving'
    })
    .toBe('settled')
}

// Nodes outside the pane are not in the document at all, so counting a hub needs the whole map in view.
async function fitMap(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Fit' }).click()
  await waitForMapSettled(page)
}

const organizeButton = (page: Page) => page.getByRole('button', { name: 'Organize with AI' })
const panel = (page: Page) => page.getByRole('region', { name: 'Topic suggestions' })

async function ask(page: Page): Promise<void> {
  await organizeButton(page).click()
}

async function openMap(page: Page, nodeCount: number): Promise<void> {
  await page.keyboard.press(`${modifier}+M`)
  await expect(mapRoot(page).locator('.react-flow__node')).toHaveCount(nodeCount)
}

interface ChatBody {
  messages?: { role: string; content: string }[]
  response_format?: { type?: string; json_schema?: { name?: string; strict?: boolean } }
}

function lastPost(mock: MockLmStudio): ChatBody | null {
  const posts = chatPosts(mock)
  return (posts[posts.length - 1]?.body as ChatBody | null) ?? null
}

function userPrompt(mock: MockLmStudio): string {
  return (lastPost(mock)?.messages ?? []).find((message) => message.role === 'user')?.content ?? ''
}

async function openOrganizedMap(mock: MockLmStudio, nodeCount = 3): Promise<Opened> {
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day4iso } })
  const seeded = await seedNotebook(opened)
  await enableAi(seeded.page, mock.url)
  await openMap(seeded.page, nodeCount)
  await ask(seeded.page)
  return seeded
}

test('an offer is a dashed hub and one panel row, and nothing reaches the database until yes', async () => {
  const mock = await startMockLmStudio()
  const opened = await openOrganizedMap(mock)
  const { page, userData } = opened
  let app = opened.app
  try {
    await expect(panel(page).locator('.map-proposal-text')).toHaveText('Milk')
    await expect(panel(page).locator('.map-proposal-topic')).toContainText('Groceries')
    await expect(panel(page).getByText('new')).toHaveCount(1)
    await expect(panel(page).getByText('Nothing is filed until you accept.')).toBeVisible()
    await expect(panel(page).getByRole('button', { name: 'Accept all' })).toHaveCount(0)

    // One batch, rows numbered from one, and no uuid crosses the wire.
    expect(chatPosts(mock)).toHaveLength(1)
    const prompt = userPrompt(mock)
    expect(prompt).toContain(`1. Milk (${day1Key})`)
    expect(prompt).toContain(`2. Eggs (${day2Key})`)
    expect(prompt).toContain(`3. Bread (${day4Key})`)
    expect(prompt).not.toContain(MILK_D1)
    expect(lastPost(mock)?.response_format).toMatchObject({
      type: 'json_schema',
      json_schema: { name: 'topic_assignments', strict: true },
    })

    await fitMap(page)
    const ghost = mapRoot(page).locator('.map-node-topic[data-ghost="1"]')
    await expect(ghost).toHaveCount(1)
    await expect(ghost).toContainText('Groceries')
    await expect(page.locator('.react-flow__edge.map-edge-proposed')).toHaveCount(1)
    await expect(page.locator('.react-flow__edge.map-edge-topic')).toHaveCount(0)
    expect(topicRows(userData)).toEqual([])
    expect(filingRows(userData)).toEqual([])

    await panel(page).getByRole('button', { name: 'Accept' }).click()
    await expect(panel(page)).toHaveCount(0)
    await expect(mapRoot(page).locator('.map-node-topic[data-ghost="1"]')).toHaveCount(0)
    await expect(page.locator('.react-flow__edge.map-edge-topic')).toHaveCount(1)
    await expect(page.locator('.react-flow__edge.map-edge-proposed')).toHaveCount(0)
    expect(topicRows(userData)).toEqual(['Groceries'])
    expect(filingRows(userData)).toEqual(['Milk -> Groceries'])

    // Accept was one step, so one step takes it back.
    await page.keyboard.press(`${modifier}+Z`)
    await expect(mapRoot(page).locator('.map-node-topic')).toHaveCount(0)
    expect(topicRows(userData)).toEqual([])
    expect(filingRows(userData)).toEqual([])
  } finally {
    await closeApp(app, userData)
    await mock.close()
  }
})

test('dismissing an offer files nothing, and the next run does not ask for the same pair', async () => {
  const mock = await startMockLmStudio()
  const opened = await openOrganizedMap(mock)
  const { page, userData } = opened
  let app = opened.app
  try {
    await panel(page).getByRole('button', { name: 'Dismiss' }).click()
    await expect(panel(page)).toHaveCount(0)
    await expect(mapRoot(page).locator('.map-node-topic')).toHaveCount(0)
    await expect(page.locator('.react-flow__edge.map-edge-proposed')).toHaveCount(0)
    expect(topicRows(userData)).toEqual([])
    expect(filingRows(userData)).toEqual([])
    expect(dismissalRows(userData)).toEqual(['Milk -> groceries'])

    // The same answer comes back, so only the remembered no can keep that row off the map.
    await ask(page)
    await expect(panel(page).getByText('No topic this time.')).toBeVisible()
    expect(chatPosts(mock)).toHaveLength(2)
    await expect(panel(page).locator('.map-proposal')).toHaveCount(0)
    await expect(mapRoot(page).locator('.map-node-topic')).toHaveCount(0)
    expect(dismissalRows(userData)).toEqual(['Milk -> groceries'])
    expect(filingRows(userData)).toEqual([])
  } finally {
    await closeApp(app, userData)
    await mock.close()
  }
})

test('Accept all files every offer as one undo step', async () => {
  const mock = await startMockLmStudio({
    organizeRows: [
      { row: 1, topic: 'Groceries' },
      { row: 2, topic: 'Breakfast' },
      { row: 3, topic: null },
    ],
  })
  const opened = await openOrganizedMap(mock)
  const { page, userData } = opened
  let app = opened.app
  try {
    await expect(panel(page).locator('.map-proposal')).toHaveCount(2)
    await expect(panel(page).getByText('2 chains')).toBeVisible()
    await fitMap(page)
    await expect(mapRoot(page).locator('.map-node-topic[data-ghost="1"]')).toHaveCount(2)
    await expect(page.locator('.react-flow__edge.map-edge-proposed')).toHaveCount(2)
    expect(filingRows(userData)).toEqual([])

    await panel(page).getByRole('button', { name: 'Accept all' }).click()
    await expect(panel(page)).toHaveCount(0)
    await expect(page.locator('.react-flow__edge.map-edge-topic')).toHaveCount(2)
    await expect(page.locator('.react-flow__edge.map-edge-proposed')).toHaveCount(0)
    expect(topicRows(userData)).toEqual(['Breakfast', 'Groceries'])
    expect(filingRows(userData)).toEqual(['Eggs -> Breakfast', 'Milk -> Groceries'])

    await page.keyboard.press(`${modifier}+Z`)
    await expect(mapRoot(page).locator('.map-node-topic')).toHaveCount(0)
    expect(topicRows(userData)).toEqual([])
    expect(filingRows(userData)).toEqual([])
  } finally {
    await closeApp(app, userData)
    await mock.close()
  }
})

test('a name the notebook already uses grows that hub instead of a second one', async () => {
  const mock = await startMockLmStudio({ organizeRows: [{ row: 1, topic: '  groceries  ' }] })
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day4iso } })
  const seeded = await seedNotebook(opened, fileBread)
  const { page, userData } = seeded
  const app = seeded.app
  try {
    await enableAi(page, mock.url)
    // Bread and its hub join the map, and Bread's name leaves the batch.
    await openMap(page, 4)
    await ask(page)
    expect(userPrompt(mock)).not.toContain('Bread')
    expect(userPrompt(mock)).toContain(`2. Eggs (${day2Key})`)

    await expect(panel(page).getByText('new')).toHaveCount(0)
    await expect(panel(page).locator('.map-proposal-text')).toHaveText('Milk')
    await fitMap(page)
    await expect(mapRoot(page).locator('.map-node-topic[data-ghost="1"]')).toHaveCount(0)
    await expect(mapRoot(page).locator('.map-node-topic')).toHaveCount(1)
    await expect(page.locator('.react-flow__edge.map-edge-proposed')).toHaveCount(1)
    await expect(page.locator('.react-flow__edge.map-edge-topic')).toHaveCount(1)

    await panel(page).getByRole('button', { name: 'Accept' }).click()
    await expect(panel(page)).toHaveCount(0)
    expect(topicRows(userData)).toEqual(['Groceries'])
    expect(filingRows(userData)).toEqual(['Bread -> Groceries', 'Milk -> Groceries'])
    await expect(page.locator('.react-flow__edge.map-edge-topic')).toHaveCount(2)
    await expect(page.locator('.react-flow__edge.map-edge-proposed')).toHaveCount(0)
  } finally {
    await closeApp(app, userData)
    await mock.close()
  }
})

test('a host that will not answer says so in the panel and changes nothing', async () => {
  const mock = await startMockLmStudio()
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day4iso } })
  const seeded = await seedNotebook(opened)
  const { page, userData } = seeded
  const app = seeded.app
  try {
    await enableAi(page, mock.url)
    await mock.close()
    await openMap(page, 3)
    await ask(page)

    await expect(panel(page).getByText('LM Studio is offline.')).toBeVisible()
    await expect(panel(page).locator('.map-proposal')).toHaveCount(0)
    await fitMap(page)
    await expect(mapRoot(page).locator('.map-node-topic')).toHaveCount(0)
    await expect(page.locator('.react-flow__edge.map-edge-proposed')).toHaveCount(0)
    expect(topicRows(userData)).toEqual([])
    expect(filingRows(userData)).toEqual([])
    expect(dismissalRows(userData)).toEqual([])
  } finally {
    await closeApp(app, userData)
    await mock.close()
  }
})

test('with margin comments switched off the button says so and never asks', async () => {
  const mock = await startMockLmStudio()
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day4iso } })
  const seeded = await seedNotebook(opened)
  const { page, userData } = seeded
  const app = seeded.app
  try {
    await enableAi(page, mock.url)
    await page.keyboard.press(`${modifier}+,`)
    await page.getByRole('checkbox', { name: 'Enable margin comments' }).uncheck()
    await page.keyboard.press('Escape')
    await openMap(page, 3)
    await ask(page)

    await expect(panel(page).getByText('Comments are off in the AI settings')).toBeVisible()
    await expect(mapRoot(page).locator('.map-node-topic')).toHaveCount(0)
    expect(chatPosts(mock)).toHaveLength(0)
    expect(filingRows(userData)).toEqual([])
  } finally {
    await closeApp(app, userData)
    await mock.close()
  }
})
