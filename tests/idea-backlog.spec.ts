import path from 'node:path'
import Database from 'better-sqlite3'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { closeApp, launchApp, modifier, writeTask } from './launch'

const day1 = '2026-11-01T12:00:00'
const day2 = '2026-11-02T12:00:00'

interface SavedRow {
  id: string
  text: string
  status: string
  dateCreated: string
}

function savedRows(userData: string): SavedRow[] {
  const db = new Database(path.join(userData, 'branchlog.sqlite'))
  db.pragma('busy_timeout = 3000')
  const rows = db.prepare('SELECT id, text, status, dateCreated FROM tasks ORDER BY rowid').all() as SavedRow[]
  db.close()
  return rows
}

function noteText(userData: string): string {
  const db = new Database(path.join(userData, 'branchlog.sqlite'))
  db.pragma('busy_timeout = 3000')
  const row = db.prepare('SELECT text FROM dayNotes').get() as { text: string } | undefined
  db.close()
  return row?.text ?? ''
}

function panel(page: Page) {
  return page.locator('.ideas-panel')
}

function cards(page: Page) {
  return page.locator('.idea-card')
}

function taskRow(page: Page, text: string) {
  return page.locator('[data-task-text]', { hasText: new RegExp(`^${text}$`) }).locator('xpath=../..')
}

async function settle(page: Page, userData: string, ...texts: string[]): Promise<void> {
  await page.keyboard.press('Escape')
  await expect.poll(() => texts.every((text) => savedRows(userData).some((row) => row.text === text))).toBe(true)
  await page.mouse.move(8, 400)
}

async function jumpTo(app: ElectronApplication, page: Page, iso: string): Promise<void> {
  await page.evaluate((next) => {
    const url = new URL(window.location.href)
    url.searchParams.set('branchlogNow', next)
    history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`)
  }, iso)
  await app.evaluate(({ powerMonitor }, next) => {
    process.env.BRANCHLOG_NOW = next
    powerMonitor.emit('resume')
  }, iso)
}

// Walking the box to the apple is what parks a row: empty, ticked, idea.
async function park(page: Page, userData: string, text: string): Promise<void> {
  await writeTask(page, text)
  await settle(page, userData, text)
  const box = taskRow(page, text).getByRole('checkbox')
  await box.click()
  await box.click()
  await expect(taskRow(page, text)).toHaveAttribute('data-idea', 'true')
}

test('the apple button and the shortcut both open the backlog, and Escape and the scrim close it', async () => {
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day1 } })
  const { app, page, userData } = opened
  try {
    await expect(panel(page)).toHaveAttribute('data-open', 'false')
    await page.getByRole('button', { name: 'Idea backlog' }).click()
    await expect(panel(page)).toHaveAttribute('data-open', 'true')
    await expect(page.getByRole('searchbox', { name: 'Search ideas' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(panel(page)).toHaveAttribute('data-open', 'false')

    await page.keyboard.press(`${modifier}+I`)
    await expect(panel(page)).toHaveAttribute('data-open', 'true')
    await page.locator('.ideas-scrim').click({ position: { x: 600, y: 300 } })
    await expect(panel(page)).toHaveAttribute('data-open', 'false')

    // Toggling is the same switch either way, and the button says which side it is on.
    await page.keyboard.press(`${modifier}+I`)
    await expect(page.getByRole('button', { name: 'Idea backlog' })).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press(`${modifier}+I`)
    await expect(page.getByRole('button', { name: 'Idea backlog' })).toHaveAttribute('aria-pressed', 'false')
  } finally {
    await closeApp(app, userData)
  }
})

test('an empty backlog says what to do, and a parked row arrives as a card', async () => {
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day1 } })
  const { app, page, userData } = opened
  try {
    await page.keyboard.press(`${modifier}+I`)
    await expect(page.locator('.ideas-empty')).toHaveText('Mark a task with the apple to park an idea here.')
    await expect(cards(page)).toHaveCount(0)
    await page.keyboard.press('Escape')

    await park(page, userData, 'a winter photo walk')
    await page.keyboard.press(`${modifier}+I`)
    await expect(cards(page)).toHaveCount(1)
    await expect(cards(page).locator('.idea-text')).toHaveText('a winter photo walk')
    await expect(page.locator('.ideas-count')).toHaveText('1')
    await expect(cards(page).locator('.idea-meta')).toHaveText('Today')
    // The same row is still on its own day, wearing the apple.
    await expect(taskRow(page, 'a winter photo walk')).toHaveAttribute('data-idea', 'true')
  } finally {
    await closeApp(app, userData)
  }
})

test('the shortcut works from inside a row without writing an italic marker', async () => {
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day1 } })
  const { app, page, userData } = opened
  try {
    const field = await writeTask(page, 'a thought worth keeping')
    await page.keyboard.press(`${modifier}+I`)
    await expect(panel(page)).toHaveAttribute('data-open', 'true')
    await expect(field).toHaveText('a thought worth keeping')
    await page.keyboard.press('Escape')
    await expect.poll(() => savedRows(userData).map((row) => row.text)).toEqual(['a thought worth keeping'])
  } finally {
    await closeApp(app, userData)
  }
})

test('the search box narrows the cards and leaves the notebook alone', async () => {
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day1 } })
  const { app, page, userData } = opened
  try {
    await park(page, userData, 'winter tyres')
    await jumpTo(app, page, day2)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Today')
    await park(page, userData, 'a card for the printer')

    await page.keyboard.press(`${modifier}+I`)
    await expect(cards(page)).toHaveCount(2)
    await expect(page.locator('.ideas-count')).toHaveText('2')
    await page.getByRole('searchbox', { name: 'Search ideas' }).fill('printer')
    await expect(cards(page)).toHaveCount(1)
    await expect(cards(page).locator('.idea-text')).toHaveText('a card for the printer')
    await expect(page.locator('.ideas-count')).toHaveText('2')
    expect(savedRows(userData).map((row) => row.status)).toEqual(['idea', 'idea'])

    await page.getByRole('searchbox', { name: 'Search ideas' }).fill('nothing matches')
    await expect(cards(page)).toHaveCount(0)
    await expect(page.locator('.ideas-empty')).toHaveText('No idea matches that search.')
  } finally {
    await closeApp(app, userData)
  }
})

test('an idea from an earlier day reads as that day, with the note under it', async () => {
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day1 } })
  const { app, page, userData } = opened
  try {
    await park(page, userData, 'a theme for the winter page')
    await page.getByRole('button', { name: 'Add a note about this day' }).click()
    await page.getByRole('textbox', { name: 'Day note' }).fill('parked here while the printer is out')
    await expect.poll(() => noteText(userData)).toBe('parked here while the printer is out')
    await page.getByRole('textbox', { name: 'Day note' }).press('Escape')

    await jumpTo(app, page, day2)
    await page.keyboard.press(`${modifier}+I`)
    await expect(cards(page)).toHaveCount(1)
    await expect(cards(page).locator('.idea-meta')).toHaveText('Sunday, November 1')
    await expect(cards(page).locator('.idea-note')).toHaveText('parked here while the printer is out')
  } finally {
    await closeApp(app, userData)
  }
})

test('editing a card renames the row on its own day', async () => {
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day1 } })
  const { app, page, userData } = opened
  try {
    await park(page, userData, 'sort the scans')
    await page.keyboard.press(`${modifier}+I`)
    const card = cards(page).locator('.idea-text')
    await card.click()
    await page.keyboard.press('End')
    await page.keyboard.type(' into albums')
    await expect(taskRow(page, 'sort the scans into albums')).toHaveCount(1)
    await expect.poll(() => savedRows(userData)[0]?.text).toBe('sort the scans into albums')
    expect(savedRows(userData)[0]?.status).toBe('idea')
  } finally {
    await closeApp(app, userData)
  }
})

test('the axe takes the idea off its day, and Undo puts it back', async () => {
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day1 } })
  const { app, page, userData } = opened
  try {
    await park(page, userData, 'rewrite the importer')
    await jumpTo(app, page, day2)
    await page.keyboard.press(`${modifier}+I`)
    await expect(cards(page)).toHaveCount(1)

    await cards(page).getByRole('button', { name: 'Delete idea' }).click()
    await expect(cards(page)).toHaveCount(0)
    await expect(page.locator('.idea-undo')).toBeVisible()
    await expect.poll(() => savedRows(userData)).toEqual([])

    await page.locator('.idea-undo').getByRole('button', { name: 'Undo' }).click()
    await expect(cards(page)).toHaveCount(1)
    await expect(page.locator('.idea-undo')).toHaveCount(0)
    await expect
      .poll(() => savedRows(userData).map((row) => [row.text, row.status, row.dateCreated]))
      .toEqual([['rewrite the importer', 'idea', '2026-11-01']])

    // The card and the row on its own day are one record, so the undo restored the row too.
    await jumpTo(app, page, day1)
    await expect(taskRow(page, 'rewrite the importer')).toHaveAttribute('data-idea', 'true')
  } finally {
    await closeApp(app, userData)
  }
})

test('taking the apple off a row drops it out of the backlog', async () => {
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day1 } })
  const { app, page, userData } = opened
  try {
    await park(page, userData, 'picked back up')
    await page.keyboard.press(`${modifier}+I`)
    await expect(cards(page)).toHaveCount(1)
    await page.keyboard.press('Escape')

    await taskRow(page, 'picked back up').getByRole('checkbox').click()
    await expect(taskRow(page, 'picked back up')).not.toHaveAttribute('data-idea')
    await expect.poll(() => savedRows(userData)[0]?.status).toBe('unchecked')
    await page.keyboard.press(`${modifier}+I`)
    await expect(cards(page)).toHaveCount(0)
    await expect(page.locator('.ideas-empty')).toHaveText('Mark a task with the apple to park an idea here.')
  } finally {
    await closeApp(app, userData)
  }
})
