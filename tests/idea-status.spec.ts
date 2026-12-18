import path from 'node:path'
import Database from 'better-sqlite3'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { closeApp, launchApp, writeTask } from './launch'

const day1 = '2026-11-01T12:00:00'
const day2 = '2026-11-02T12:00:00'

interface SavedRow {
  id: string
  text: string
  status: string
  dateCreated: string
  parentId: string | null
}

function savedRows(userData: string): SavedRow[] {
  const db = new Database(path.join(userData, 'branchlog.sqlite'))
  db.pragma('busy_timeout = 3000')
  const rows = db
    .prepare('SELECT id, text, status, dateCreated, parentId FROM tasks ORDER BY rowid')
    .all() as SavedRow[]
  db.close()
  return rows
}

function taskRow(page: Page, text: string) {
  return page.locator('[data-task-text]', { hasText: new RegExp(`^${text}$`) }).locator('xpath=../..')
}

// Typing lands 200ms later, and a clock jump reads the saved rows, so the field has to be left
// before the day moves.
async function settle(page: Page, userData: string, ...texts: string[]): Promise<void> {
  await page.keyboard.press('Escape')
  await expect
    .poll(() => texts.every((text) => savedRows(userData).some((row) => row.text === text)))
    .toBe(true)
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

async function tokenColor(page: Page, token: string): Promise<string> {
  return page.evaluate((name) => {
    const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
    const probe = document.createElement('span')
    probe.style.color = raw
    probe.style.position = 'absolute'
    probe.style.opacity = '0'
    document.body.append(probe)
    const color = getComputedStyle(probe).color
    probe.remove()
    return color
  }, token)
}

function painted(page: Page, selector: string, property: string) {
  return page
    .locator(selector)
    .first()
    .evaluate((element, name) => getComputedStyle(element).getPropertyValue(name), property)
}

test('the box cycles an empty box, a tick, the apple, and back to an empty box', async () => {
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day1 } })
  const { app, page, userData } = opened
  try {
    await writeTask(page, 'cycle me')
    await settle(page, userData, 'cycle me')
    const row = taskRow(page, 'cycle me')
    const box = row.getByRole('checkbox')
    await expect(box).toHaveAccessibleName('Mark task done')

    await box.click()
    await expect(row).toHaveAttribute('data-state', 'done')
    await expect(row).not.toHaveAttribute('data-idea')
    await expect.poll(() => savedRows(userData)[0]?.status).toBe('checked')

    // The second click parks it, and parking is not finishing.
    await expect(box).toHaveAccessibleName('Park this as an idea')
    await box.click()
    await expect(row).toHaveAttribute('data-idea', 'true')
    await expect(row).toHaveAttribute('data-state', 'open')
    await expect(box).toHaveAttribute('aria-checked', 'false')
    await expect(box).toHaveAccessibleName('Take this off the idea state')
    await expect.poll(() => savedRows(userData)[0]?.status).toBe('idea')
    expect(await savedRows(userData)[0]?.dateCreated).toBe('2026-11-01')

    await box.click()
    await expect(row).not.toHaveAttribute('data-idea')
    await expect(row).toHaveAttribute('data-state', 'open')
    await expect.poll(() => savedRows(userData)[0]?.status).toBe('unchecked')
  } finally {
    await closeApp(app, userData)
  }
})

test('the apple replaces the box, keeps the row open, and wears the idea token', async () => {
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day1 } })
  const { app, page, userData } = opened
  try {
    await writeTask(page, 'park this thought')
    await settle(page, userData, 'park this thought')
    const row = taskRow(page, 'park this thought')
    await row.getByRole('checkbox').click()
    await row.getByRole('checkbox').click()
    await expect(row).toHaveAttribute('data-idea', 'true')

    const apple = row.locator('.task-check svg')
    await expect(apple).toHaveCount(1)
    const box = await row.locator('.task-check').boundingBox()
    const glyph = await apple.boundingBox()
    if (!box || !glyph) throw new Error('The apple has no box')
    expect(glyph.width).toBeLessThanOrEqual(box.width)
    expect(glyph.height).toBeLessThanOrEqual(box.height)
    expect(await painted(page, '[data-idea="true"] .task-check svg', 'color')).toBe(
      await tokenColor(page, '--idea'),
    )
    // The text of a parked row is still the person's own line, not struck through like a finished one.
    expect(await painted(page, '[data-idea="true"] .bullet-text', 'text-decoration-line')).not.toBe('line-through')
  } finally {
    await closeApp(app, userData)
  }
})

test('right-clicking the box picks a state instead of walking the cycle', async () => {
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day1 } })
  const { app, page, userData } = opened
  try {
    await writeTask(page, 'pick it directly')
    await settle(page, userData, 'pick it directly')
    const row = taskRow(page, 'pick it directly')
    await row.locator('.task-check').click({ button: 'right' })
    const menu = page.getByRole('menu', { name: 'Task state' })
    await expect(menu).toBeVisible()
    await expect(menu.getByRole('menuitemradio', { name: 'Not done' })).toHaveAttribute('aria-checked', 'true')
    await menu.getByRole('menuitemradio', { name: 'Idea' }).click()
    await expect(menu).toHaveCount(0)
    await expect(row).toHaveAttribute('data-idea', 'true')
    await expect.poll(() => savedRows(userData)[0]?.status).toBe('idea')

    await row.locator('.task-check').click({ button: 'right' })
    await expect(menu.getByRole('menuitemradio', { name: 'Idea' })).toHaveAttribute('aria-checked', 'true')
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    await expect.poll(() => savedRows(userData)[0]?.status).toBe('idea')
  } finally {
    await closeApp(app, userData)
  }
})

test('a parked row still takes a branch, and a parked branch is an idea too', async () => {
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day1 } })
  const { app, page, userData } = opened
  try {
    await writeTask(page, 'parked parent')
    await settle(page, userData, 'parked parent')
    const parent = taskRow(page, 'parked parent')
    await parent.getByRole('checkbox').click()
    await parent.getByRole('checkbox').click()
    await expect(parent).toHaveAttribute('data-idea', 'true')

    await parent.getByRole('button', { name: 'Branch from this task' }).click()
    const branch = page.locator('.react-flow__node-branch')
    await expect(branch).toHaveCount(1)
    await page.keyboard.type('parked child')
    await settle(page, userData, 'parked child')
    const parkedParent = savedRows(userData).find((item) => item.text === 'parked parent')
    if (!parkedParent) throw new Error('The parked parent was never saved')
    await expect
      .poll(() => savedRows(userData).find((item) => item.text === 'parked child')?.parentId)
      .toBe(parkedParent.id)

    await branch.locator('[data-task-text]').click()
    await branch.getByRole('checkbox').click()
    await branch.getByRole('checkbox').click()
    await expect(branch.locator('[data-idea="true"]')).toHaveCount(1)
    await expect
      .poll(() => savedRows(userData).find((row) => row.text === 'parked child')?.status)
      .toBe('idea')
  } finally {
    await closeApp(app, userData)
  }
})

test('a parked row never comes forward on a later day', async () => {
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day1 } })
  const { app, page, userData } = opened
  try {
    await writeTask(page, 'stay parked')
    await settle(page, userData, 'stay parked')
    const row = taskRow(page, 'stay parked')
    await row.getByRole('checkbox').click()
    await row.getByRole('checkbox').click()
    await expect.poll(() => savedRows(userData)[0]?.status).toBe('idea')

    await jumpTo(app, page, day2)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Today')
    await expect(page.locator('[data-task-text]')).toHaveCount(0)
    expect(savedRows(userData)).toHaveLength(1)
  } finally {
    await closeApp(app, userData)
  }
})
