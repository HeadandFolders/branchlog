import path from 'node:path'
import Database from 'better-sqlite3'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { closeApp, launchApp, modifier, writeTask } from './launch'

const IDEA_DRAG_TYPE = 'application/x-branchlog-idea'
const day1 = '2026-11-01T12:00:00'
const day2 = '2026-11-02T12:00:00'
const ideaText = 'a map of every backup this machine holds'

interface SavedRow {
  id: string
  text: string
  status: string
  dateCreated: string
  parentId: string | null
  orderIndex: number
}

function savedRows(userData: string): SavedRow[] {
  const db = new Database(path.join(userData, 'branchlog.sqlite'))
  db.pragma('busy_timeout = 3000')
  const rows = db
    .prepare('SELECT id, text, status, dateCreated, parentId, orderIndex FROM tasks ORDER BY rowid')
    .all() as SavedRow[]
  db.close()
  return rows
}

function panel(page: Page) {
  return page.locator('.ideas-panel')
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

// Where a card is let go: the empty canvas to the right of the backlog and its scrim.
async function dropPoint(page: Page): Promise<{ x: number; y: number }> {
  const box = await page.locator('.react-flow__pane').boundingBox()
  if (!box) throw new Error('Canvas pane is missing')
  return { x: box.x + box.width * 0.78, y: box.y + box.height * 0.6 }
}

async function dragIdea(
  page: Page,
  at: { x: number; y: number },
  id: string,
  options: { drop: boolean },
): Promise<void> {
  await page.evaluate(
    ({ at, id, drop, type }) => {
      const transfer = new DataTransfer()
      transfer.setData(type, id)
      const target = document.elementFromPoint(at.x, at.y) ?? document.body
      const init = { bubbles: true, cancelable: true, dataTransfer: transfer, clientX: at.x, clientY: at.y }
      target.dispatchEvent(new DragEvent('dragover', init))
      if (drop) target.dispatchEvent(new DragEvent('drop', init))
    },
    { at, id, drop: options.drop, type: IDEA_DRAG_TYPE },
  )
}

async function parkOnDay1(page: Page, userData: string): Promise<string> {
  await writeTask(page, ideaText)
  await settle(page, userData, ideaText)
  const box = taskRow(page, ideaText).getByRole('checkbox')
  await box.click()
  await box.click()
  await expect(taskRow(page, ideaText)).toHaveAttribute('data-idea', 'true')
  const parked = savedRows(userData).find((row) => row.status === 'idea')
  if (!parked) throw new Error('The idea was never parked')
  return parked.id
}

test('a card dropped on today becomes a plain linked row, and the idea stays parked', async () => {
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day1 } })
  const { app, page, userData } = opened
  try {
    const ideaId = await parkOnDay1(page, userData)
    await jumpTo(app, page, day2)
    await expect(page.locator('[data-task-text]')).toHaveCount(0)

    await page.keyboard.press(`${modifier}+I`)
    await expect(panel(page)).toHaveAttribute('data-open', 'true')
    await dragIdea(page, await dropPoint(page), ideaId, { drop: true })

    const copy = taskRow(page, ideaText)
    await expect(copy).toHaveCount(1)
    await expect(copy).not.toHaveAttribute('data-idea')
    await expect(copy.locator('.continuation-dot')).toHaveCount(1)
    await expect(copy.locator('.continuation-dot')).toHaveAttribute('aria-label', /Continued from/)
    // A drop is the end of the drag: the panel steps aside so the new row can be read.
    await expect(panel(page)).toHaveAttribute('data-open', 'false')
    await expect
      .poll(() =>
        savedRows(userData).map((row) => [row.text, row.status, row.dateCreated, row.parentId === ideaId]),
      )
      .toEqual([
        [ideaText, 'idea', '2026-11-01', false],
        [ideaText, 'unchecked', '2026-11-02', true],
      ])
  } finally {
    await closeApp(app, userData)
  }
})

test('the same idea can be dropped again, and the second copy lands below the first', async () => {
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day1 } })
  const { app, page, userData } = opened
  try {
    const ideaId = await parkOnDay1(page, userData)
    await jumpTo(app, page, day2)
    const at = await dropPoint(page)

    await page.keyboard.press(`${modifier}+I`)
    await dragIdea(page, at, ideaId, { drop: true })
    await expect(taskRow(page, ideaText)).toHaveCount(1)

    // The card is still in the backlog after the first drop, so the list can open again and offer it.
    await page.keyboard.press(`${modifier}+I`)
    await expect(page.locator('.idea-card')).toHaveCount(1)
    await dragIdea(page, at, ideaId, { drop: true })
    await expect(page.locator('[data-task-text]', { hasText: new RegExp(`^${ideaText}$`) })).toHaveCount(2)

    const copies = savedRows(userData).filter((row) => row.dateCreated === '2026-11-02')
    expect(copies).toHaveLength(2)
    expect(copies.map((row) => row.orderIndex)).toEqual([0, 1])
    expect(copies.every((row) => row.parentId === ideaId && row.status === 'unchecked')).toBe(true)
    expect(savedRows(userData).filter((row) => row.status === 'idea')).toHaveLength(1)
  } finally {
    await closeApp(app, userData)
  }
})

test('an earlier day refuses the card and says so', async () => {
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day1 } })
  const { app, page, userData } = opened
  try {
    const ideaId = await parkOnDay1(page, userData)
    await jumpTo(app, page, day2)
    await page.keyboard.press(`${modifier}+I`)
    await dragIdea(page, await dropPoint(page), ideaId, { drop: false })
    await expect(page.locator('.ideas-cue')).toHaveCount(0)
    await page.keyboard.press(`${modifier}+I`)

    await jumpTo(app, page, day1)
    await page.keyboard.press(`${modifier}+I`)
    const at = await dropPoint(page)
    await dragIdea(page, at, ideaId, { drop: false })
    await expect(page.locator('.ideas-cue')).toHaveText('An idea can only land on today.')
    await dragIdea(page, at, ideaId, { drop: true })
    await expect(page.locator('.ideas-cue')).toHaveCount(0)
    expect(savedRows(userData)).toHaveLength(1)
    await expect(taskRow(page, ideaText)).toHaveCount(1)
  } finally {
    await closeApp(app, userData)
  }
})

test('one undo takes the dropped copy back and leaves the idea alone', async () => {
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day1 } })
  const { app, page, userData } = opened
  try {
    const ideaId = await parkOnDay1(page, userData)
    await jumpTo(app, page, day2)
    await page.keyboard.press(`${modifier}+I`)
    await dragIdea(page, await dropPoint(page), ideaId, { drop: true })
    await expect(taskRow(page, ideaText)).toHaveCount(1)

    await page.keyboard.press(`${modifier}+Z`)
    await expect(page.locator('[data-task-text]')).toHaveCount(0)
    await expect
      .poll(() => savedRows(userData).map((row) => [row.dateCreated, row.status]))
      .toEqual([['2026-11-01', 'idea']])

    await page.keyboard.press(`${modifier}+Shift+Z`)
    await expect(taskRow(page, ideaText)).toHaveCount(1)
    expect(savedRows(userData).find((row) => row.dateCreated === '2026-11-02')?.parentId).toBe(ideaId)
  } finally {
    await closeApp(app, userData)
  }
})
