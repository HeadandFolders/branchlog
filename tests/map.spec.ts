import { randomUUID } from 'node:crypto'
import path from 'node:path'
import Database from 'better-sqlite3'
import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { closeApp, launchApp, modifier } from './launch'

const day1 = '2026-11-01T12:00:00'
const day2iso = '2026-11-02T12:00:00'
const day4iso = '2026-11-04T12:00:00'
const day1Key = '2026-11-01'
const day2Key = '2026-11-02'
const day4Key = '2026-11-04'

// The main process reads a task id only from a UUID, so a hand-seeded row has to carry one too:
// with any other shape its drag, its checkbox and its undo are all rejected as an invalid request.
const MILK_D1 = randomUUID()
const MILK_D2 = randomUUID()
const MILK_D4 = randomUUID()
const EGGS = randomUUID()
const BREAD = randomUUID()

// Blank rows exist to prove the map hides them: one chain with two empty copies, one chain whose newest
// copy is blank, and plain text rows for the count to compare against.
const BLANK_D1 = randomUUID()
const BLANK_D2 = randomUUID()
const WROTE = randomUUID()
const OLDER_TEXT = randomUUID()
const OLDER_BLANK = randomUUID()

interface SeedTask {
  id: string
  text: string
  dateCreated: string
  parentId?: string | null
  carriedFromId?: string | null
  chainId?: string | null
  orderIndex?: number
}

interface MapRow {
  id: string
  text: string
  dateCreated: string
  x: number
  y: number
}

interface Box {
  x: number
  y: number
  width: number
  height: number
}

function openMap(page: Page): Promise<void> {
  return page.keyboard.press(`${modifier}+M`)
}

// The map is a lazy chunk that only then reads its rows, so the keystroke is half the wait. Its own
// canvas is the only honest place to count nodes: the daily page is React Flow as well.
async function openMapView(page: Page, nodeCount: number): Promise<void> {
  await openMap(page)
  await expect(mapRoot(page).locator('.react-flow__node')).toHaveCount(nodeCount)
  await waitForMapSettled(page)
}

// Nodes outside the pane are not in the document at all, so counting every node needs the whole map
// in view first. Fit moves the screen box and no node.
async function fitMap(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Fit' }).click()
  await waitForMapSettled(page)
}

// The map opens in mind mode. A test that reads date columns or a left-to-right copy flow asks the
// toolbar for the timeline geometry it describes.
async function setTimeline(page: Page): Promise<void> {
  await page.getByRole('group', { name: 'Map shape' }).getByRole('button', { name: 'Timeline' }).click()
  await expect(mapRoot(page)).toHaveAttribute('data-map-mode', 'timeline')
}

// The map fits its view once the nodes have painted, which moves every screen box without moving a
// single node. Two samples in a row on the same boxes is the only honest proof the fit has landed.
async function waitForMapSettled(page: Page): Promise<void> {
  let last = ''
  await expect
    .poll(async () => {
      const now = await viewport(page)
      const boxes = Object.entries(await nodeRects(page))
        .map(([id, box]) => `${id}:${box.x.toFixed(1)},${box.y.toFixed(1)}`)
        .join('|')
      const signature = `${now.x.toFixed(1)},${now.y.toFixed(1)},${now.zoom.toFixed(4)}|${boxes}`
      const settled = last !== '' && signature === last
      last = signature
      return settled ? 'settled' : 'moving'
    })
    .toBe('settled')
}

function mapRoot(page: Page) {
  return page.locator('.map-canvas')
}

function nodeById(page: Page, id: string) {
  return page.locator(`.react-flow__node[data-id="${id}"]`)
}

// The state lives on the pill the map paints, not on the React Flow wrapper around it.
function nodeStateById(page: Page, id: string) {
  return nodeById(page, id).locator('.map-node')
}

function nodeTexts(page: Page) {
  return page.locator('.map-node-text').allTextContents()
}

async function nodeRects(page: Page): Promise<Record<string, Box>> {
  return page.evaluate(() => {
    const rects: Record<string, Box> = {}
    for (const element of document.querySelectorAll<HTMLElement>('.map-canvas .react-flow__node[data-id]')) {
      const id = element.dataset.id ?? ''
      if (!id) continue
      const rect = element.getBoundingClientRect()
      rects[id] = { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
    }
    return rects
  })
}

async function flowPoint(page: Page, id: string): Promise<{ x: number; y: number }> {
  const point = await page.evaluate((nodeId) => {
    const element = document.querySelector<HTMLElement>(`.map-canvas .react-flow__node[data-id="${nodeId}"]`)
    if (!element) throw new Error(`Missing node ${nodeId}`)
    const rect = element.getBoundingClientRect()
    const viewport = document.querySelector<HTMLElement>('.react-flow__viewport')
    if (!viewport) throw new Error('Missing viewport')
    const transform = viewport.style.transform
    const move = /translate(?:3d)?\(\s*([-\d.]+)px,\s*([-\d.]+)px/.exec(transform)
    const zoom = Number(/scale\(\s*([-\d.]+)\s*\)/.exec(transform)?.[1])
    const flow = document.querySelector<HTMLElement>('.react-flow')
    if (!move || !flow || !Number.isFinite(zoom) || zoom === 0) throw new Error(transform)
    const flowRect = flow.getBoundingClientRect()
    return {
      x: (rect.x - flowRect.left - Number(move[1])) / zoom,
      y: (rect.y - flowRect.top - Number(move[2])) / zoom,
    }
  }, id)
  return point
}

// A node id is a uuid, so a collision also names the pill the person sees.
function nodeLabels(page: Page): Promise<Record<string, string>> {
  return page.evaluate(() => {
    const labels: Record<string, string> = {}
    for (const element of document.querySelectorAll<HTMLElement>('.map-canvas .react-flow__node[data-id]')) {
      labels[element.dataset.id ?? ''] = element.querySelector('.map-node-text')?.textContent ?? ''
    }
    return labels
  })
}

function expectNoOverlaps(rects: Record<string, Box>, labels: Record<string, string> = {}): void {
  const name = (id: string): string => `${labels[id] ? `"${labels[id]}" ` : ''}${id}`
  const entries = Object.entries(rects)
  const pairs: string[] = []
  for (const [firstKey, a] of entries) {
    for (const [secondKey, b] of entries) {
      if (firstKey >= secondKey) continue
      const overlapping = a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
      if (overlapping) pairs.push(`${name(firstKey)} at ${Math.round(a.x)},${Math.round(a.y)} ${Math.round(a.width)}x${Math.round(a.height)}
and ${name(secondKey)} at ${Math.round(b.x)},${Math.round(b.y)} ${Math.round(b.width)}x${Math.round(b.height)}`)
    }
  }
  expect(pairs).toEqual([])
}

// A token value resolved the way the page paints it, so hex and rgb() compare honestly.
async function tokenColor(page: Page, token: string): Promise<string> {
  return page.evaluate((name) => {
    const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
    const probe = document.createElement('span')
    probe.style.color = raw
    probe.style.position = 'absolute'
    probe.style.opacity = '0'
    document.body.append(probe)
    const resolved = getComputedStyle(probe).color
    probe.remove()
    return resolved
  }, token)
}

interface EdgePaint {
  stroke: string
  dash: string
  markerId: string
  markerWidth: number
  markerFill: string
}

// XPath over SVG children does not match in the page, so the arrowhead path is found the way the
// browser sees it: from the edge group down, then its marker by id.
function edgePaint(page: Page, kind: 'branch' | 'carry'): Promise<EdgePaint[]> {
  return page
    .locator(`.react-flow__edge.map-edge-${kind}`)
    .evaluateAll((groups) =>
      groups.flatMap((group) =>
        [...group.querySelectorAll<SVGPathElement>('path[marker-end]')].map((path) => {
          const style = getComputedStyle(path)
          const reference = path.getAttribute('marker-end') ?? ''
          const markerId = /^url\(['"]?#(.+?)['"]?\)$/.exec(reference)?.[1] ?? ''
          const marker = markerId === '' ? null : document.getElementById(markerId)
          if (!marker) throw new Error(`Arrowhead "${reference}" points at nothing`)
          const head = marker.querySelector('polyline, path')
          return {
            stroke: style.stroke,
            dash: style.strokeDasharray,
            markerId,
            markerWidth: Number(marker.getAttribute('markerWidth') ?? 0),
            markerFill: head ? getComputedStyle(head).fill : '',
          }
        }),
      ),
    )
}

async function activeNodeId(page: Page): Promise<string> {
  return page.evaluate(() => {
    const element = document.activeElement
    return element instanceof HTMLElement ? (element.dataset.id ?? '') : ''
  })
}

async function activeTaskId(page: Page): Promise<string> {
  return page.evaluate(() =>
    document.activeElement instanceof HTMLElement ? (document.activeElement.dataset.taskId ?? '') : '',
  )
}

async function focusNode(page: Page, id: string): Promise<void> {
  await page.evaluate((nodeId) => {
    const element = document.querySelector<HTMLElement>(`.map-canvas .react-flow__node[data-id="${nodeId}"]`)
    if (!element) throw new Error(`Missing node ${nodeId}`)
    element.focus()
  }, id)
}

async function dragBox(page: Page, from: Box, dx: number, dy: number): Promise<void> {
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  const steps = 12
  for (let step = 1; step <= steps; step += 1) {
    await page.mouse.move(
      from.x + from.width / 2 + (dx * step) / steps,
      from.y + from.height / 2 + (dy * step) / steps,
    )
  }
  await page.mouse.up()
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

function seedDb(userData: string, run: (db: Database.Database) => void): void {
  const db = new Database(path.join(userData, 'branchlog.sqlite'))
  db.pragma('busy_timeout = 3000')
  run(db)
  db.close()
}

async function seedNotebook(app: ElectronApplication, userData: string): Promise<void> {
  await closeApp(app, userData, true)
  seedDb(userData, (db) => {
    db.prepare(
      `INSERT INTO settings (key, value) VALUES ('autoCarry', '0')
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    ).run()
    const insert = db.prepare(
      `INSERT INTO tasks (id, text, dateCreated, parentId, carriedFromId, chainId, orderIndex)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    // Milk is one chain carried over three days; Eggs branches from it on day 2, Bread from Eggs on day 4.
    const seeds: SeedTask[] = [
      { id: MILK_D1, text: 'Milk', dateCreated: day1Key },
      { id: MILK_D2, text: 'Milk', dateCreated: day2Key, carriedFromId: MILK_D1, chainId: MILK_D1 },
      { id: MILK_D4, text: 'Milk', dateCreated: day4Key, carriedFromId: MILK_D2, chainId: MILK_D1 },
      { id: EGGS, text: 'Eggs', dateCreated: day2Key, parentId: MILK_D1, orderIndex: 1 },
      { id: BREAD, text: 'Bread', dateCreated: day4Key, parentId: EGGS, orderIndex: 1 },
    ]
    for (const seed of seeds) {
      insert.run(
        seed.id,
        seed.text,
        seed.dateCreated,
        seed.parentId ?? null,
        seed.carriedFromId ?? null,
        seed.chainId ?? '',
        seed.orderIndex ?? 0,
      )
    }
  })
}

function savedMapPositions(userData: string): MapRow[] {
  const rows: MapRow[] = []
  seedDb(userData, (db) => {
    const found = db
      .prepare(
        `SELECT t.id, t.text, t.dateCreated, mp.x, mp.y
         FROM mapPositions mp JOIN tasks t ON t.id = mp.taskId
         ORDER BY t.dateCreated, t.orderIndex`,
      )
      .all() as MapRow[]
    rows.push(...found)
  })
  return rows
}

function savedX(userData: string, taskId: string): number | null {
  const row = savedMapPositions(userData).find((entry) => entry.id === taskId)
  return row ? Math.round(row.x) : null
}

function settingValue(userData: string, key: string): string | null {
  let value: string | null = null
  seedDb(userData, (db) => {
    const row = db.prepare(`SELECT value FROM settings WHERE key = ?`).get(key) as { value: string } | undefined
    value = row?.value ?? null
  })
  return value
}

function savedChainColumn(userData: string, column: 'dateCompleted' | 'droppedAt'): (string | null)[] {
  const rows: { value: string | null }[] = []
  seedDb(userData, (db) => {
    const found = db
      .prepare(
        `SELECT ${column} AS value FROM tasks
         WHERE chainId = ? ORDER BY dateCreated`,
      )
      .all(MILK_D1) as { value: string | null }[]
    rows.push(...found)
  })
  return rows.map((row) => row.value)
}

function heading(page: Page) {
  return page.getByRole('heading', { level: 1 })
}

function taskRow(page: Page, text: string) {
  return page.locator('[data-task-text]', { hasText: new RegExp(`^${text}$`) }).locator('xpath=../..')
}

async function restartOnDay4(app: ElectronApplication, userData: string) {
  await closeApp(app, userData, true)
  return launchApp(userData, { env: { BRANCHLOG_NOW: day4iso } })
}

test('the Concept Map opens from the menu, the shortcut and the toolbar, and closes back', async () => {
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day4iso } })
  const { app, page, userData } = opened
  try {
    const menu = await app.evaluate(({ Menu }) => {
      const go = Menu.getApplicationMenu()?.items.find((item) => item.label === 'Go')
      const item = go?.submenu?.items.find((entry) => entry.label === 'Concept Map')
      return { enabled: item?.enabled ?? false, accelerator: item?.accelerator ?? '' }
    })
    expect(menu.enabled).toBe(true)
    expect(menu.accelerator).toBe('CmdOrCtrl+M')

    await page.getByRole('button', { name: 'Menu' }).click()
    await page.getByRole('menuitem', { name: /Concept Map/ }).click()
    await expect(mapRoot(page)).toBeVisible()
    await expect(page.getByRole('toolbar', { name: 'Concept map' })).toBeVisible()

    await page.getByRole('button', { name: 'Back' }).click()
    await expect(mapRoot(page)).toHaveCount(0)

    await openMap(page)
    await expect(mapRoot(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(heading(page)).toHaveText('Today')

    await openMap(page)
    await expect(mapRoot(page)).toBeVisible()
    await openMap(page)
    await expect(mapRoot(page)).toHaveCount(0)
  } finally {
    await closeApp(app, userData)
  }
})

test('a fresh notebook shows a calm empty map with nothing to drag or arrange', async () => {
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day4iso } })
  const { app, page, userData } = opened
  try {
    await openMap(page)
    await expect(page.locator('.map-note-title')).toHaveText('Nothing to map yet.')
    await expect(page.locator('.react-flow__node')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Re-arrange' })).toBeDisabled()
    await expect(page.getByRole('button', { name: 'Fit' })).toBeDisabled()
    await expect(page.getByRole('note', { name: 'Map legend' })).toBeVisible()
  } finally {
    await closeApp(app, userData)
  }
})

test('a task with nothing written is no node, but stays on its day', async () => {
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day4iso } })
  let app = opened.app
  let page = opened.page
  let userData = opened.userData
  try {
    await closeApp(app, userData, true)
    seedDb(userData, (db) => {
      const insert = db.prepare(
        `INSERT INTO tasks (id, text, dateCreated, parentId, carriedFromId, chainId, orderIndex)
         VALUES (?, ?, ?, NULL, ?, ?, ?)`,
      )
      const seeds: SeedTask[] = [
        { id: WROTE, text: 'Wrote', dateCreated: day2Key },
        { id: BLANK_D1, text: '', dateCreated: day1Key },
        { id: BLANK_D2, text: '  ', dateCreated: day2Key, carriedFromId: BLANK_D1, chainId: BLANK_D1 },
        { id: OLDER_TEXT, text: 'Older text', dateCreated: day1Key },
        { id: OLDER_BLANK, text: '\t', dateCreated: day4Key, carriedFromId: OLDER_TEXT, chainId: OLDER_TEXT },
      ]
      for (const seed of seeds) {
        insert.run(seed.id, seed.text, seed.dateCreated, seed.carriedFromId ?? null, seed.chainId ?? '', 0)
      }
    })
    const restarted = await launchApp(userData, { env: { BRANCHLOG_NOW: day4iso } })
    app = restarted.app
    page = restarted.page
    userData = restarted.userData

    await openMap(page)
    await expect(mapRoot(page).locator('.react-flow__node')).toHaveCount(2)
    expect((await nodeTexts(page)).sort()).toEqual(['Older text', 'Wrote'])
    await expect(page.locator('.map-node-text', { hasText: 'Empty task' })).toHaveCount(0)

    await page.keyboard.press('Escape')
    const rows = page.locator('[data-task-text]')
    const previous = page.getByRole('button', { name: 'Previous day' })
    await previous.click()
    await previous.click()
    await expect(rows).toHaveCount(2)
    await expect(page.locator(`[data-task-id="${BLANK_D2}"]`)).toBeVisible()
    await previous.click()
    await expect(rows).toHaveCount(2)
    await expect(page.locator(`[data-task-id="${BLANK_D1}"]`)).toBeVisible()
  } finally {
    await closeApp(app, userData)
  }
})

test('the legend collapses to a chip and comes back', async () => {
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day4iso } })
  const { app, page, userData } = opened
  try {
    await openMap(page)
    const legend = page.getByRole('note', { name: 'Map legend' })
    await expect(legend.getByText('Branched from')).toBeVisible()
    await expect(legend.getByText('Same task, carried to another day')).toBeVisible()
    await legend.getByRole('button', { name: 'Collapse legend' }).click()
    await expect(legend).toHaveCount(0)
    const chip = page.getByRole('button', { name: 'Legend', exact: true })
    await expect(chip).toHaveAttribute('aria-expanded', 'false')
    await chip.click()
    await expect(legend.getByText('Branched from')).toBeVisible()
  } finally {
    await closeApp(app, userData)
  }
})

test('every task and both link kinds are drawn, each with its own arrow and color', async () => {
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day1 } })
  let app = opened.app
  let page = opened.page
  let userData = opened.userData
  try {
    await seedNotebook(app, userData)
    const restarted = await launchApp(userData, { env: { BRANCHLOG_NOW: day4iso } })
    app = restarted.app
    page = restarted.page
    userData = restarted.userData

    await openMap(page)
    await setTimeline(page)
    await fitMap(page)
    await expect(page.locator('.react-flow__node')).toHaveCount(3)
    expect((await nodeTexts(page)).sort()).toEqual(['Bread', 'Eggs', 'Milk'])
    await expect(nodeStateById(page, MILK_D1)).toHaveAttribute('data-state', 'open')
    await expect(nodeStateById(page, EGGS)).toHaveAttribute('data-state', 'open')

    // A collapsed chain keeps its carry inside the badge, so only branch links are drawn yet.
    await expect(page.locator('.react-flow__edge.map-edge-branch')).toHaveCount(2)
    await expect(page.locator('.react-flow__edge.map-edge-carry')).toHaveCount(0)

    await nodeById(page, MILK_D1).getByRole('button', { name: /Carried across 3 days/ }).click()
    await fitMap(page)
    await expect(page.locator('.react-flow__node')).toHaveCount(5)
    await expect(page.locator('.react-flow__edge.map-edge-branch')).toHaveCount(2)
    await expect(page.locator('.react-flow__edge.map-edge-carry')).toHaveCount(2)

    const edgeColor = await tokenColor(page, '--edge')
    const carryColor = await tokenColor(page, '--carried')
    const branches = await edgePaint(page, 'branch')
    const carried = await edgePaint(page, 'carry')
    expect(branches).toHaveLength(2)
    expect(carried).toHaveLength(2)
    for (const edge of branches) {
      expect(edge.stroke).toBe(edgeColor)
      expect(edge.markerFill).toBe(edgeColor)
      expect(edge.dash).toBe('none')
    }
    for (const edge of carried) {
      expect(edge.stroke).toBe(carryColor)
      expect(edge.markerFill).toBe(carryColor)
      expect(edge.dash).toMatch(/4/)
    }
    // The two kinds differ by shape as well as color: the carry arrowhead is the smaller one.
    expect(Math.min(...branches.map((edge) => edge.markerWidth))).toBeGreaterThan(
      Math.max(...carried.map((edge) => edge.markerWidth)),
    )
    expect(new Set([...branches, ...carried].map((edge) => edge.markerId)).size).toBe(2)

    expect((await page.locator('.map-date-label').allTextContents()).sort()).toEqual([
      'Nov 1',
      'Nov 2',
      'Nov 4',
    ])
  } finally {
    await closeApp(app, userData)
  }
})

test('a collapsed chain badges its day count and expands into date columns', async () => {
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day1 } })
  let app = opened.app
  let page = opened.page
  let userData = opened.userData
  try {
    await seedNotebook(app, userData)
    const restarted = await launchApp(userData, { env: { BRANCHLOG_NOW: day4iso } })
    app = restarted.app
    page = restarted.page
    userData = restarted.userData

    await openMap(page)
    await setTimeline(page)
    const milk = nodeById(page, MILK_D1)
    await expect(milk.locator('.map-node-date')).toHaveText('Nov 1 – Nov 4')
    const badge = milk.getByRole('button', { name: /Carried across 3 days/ })
    await expect(badge).toHaveText('3 days')
    await expect(badge).toHaveAttribute('aria-expanded', 'false')

    await badge.click()
    await fitMap(page)
    await expect(nodeById(page, MILK_D2)).toBeVisible()
    await expect(nodeById(page, MILK_D4)).toBeVisible()
    await expect(page.locator('.react-flow__node')).toHaveCount(5)
    await expect(page.locator('.react-flow__edge.map-edge-carry')).toHaveCount(2)

    const collapse = nodeById(page, MILK_D4).getByRole('button', { name: /Carried across 3 days/ })
    await expect(collapse).toHaveAttribute('aria-expanded', 'true')
    await collapse.click()
    await expect(page.locator('.react-flow__node')).toHaveCount(3)
    await expect(nodeById(page, MILK_D1)).toBeVisible()
  } finally {
    await closeApp(app, userData)
  }
})

test('dragging saves one position per drag, keeps it across a restart, and undoes in one step', async () => {
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day1 } })
  let app = opened.app
  let page = opened.page
  let userData = opened.userData
  try {
    await seedNotebook(app, userData)
    const restarted = await launchApp(userData, { env: { BRANCHLOG_NOW: day4iso } })
    app = restarted.app
    page = restarted.page
    userData = restarted.userData

    await openMapView(page, 3)
    const start = await nodeRects(page)
    const eggs = start[EGGS] as Box
    await page.mouse.move(eggs.x + eggs.width / 2, eggs.y + eggs.height / 2)
    await page.mouse.down()
    await page.mouse.move(eggs.x + eggs.width / 2 + 60, eggs.y + eggs.height / 2 + 40, { steps: 6 })
    expect(savedMapPositions(userData), 'a drag writes nothing while the pointer is down').toEqual([])
    await page.mouse.up()
    await waitForMapSettled(page)

    const afterFirst = await flowPoint(page, EGGS)
    const movedEggs = (await nodeRects(page))[EGGS] as Box
    expect(movedEggs.x - eggs.x).toBeGreaterThan(20)
    expect(movedEggs.y - eggs.y).toBeGreaterThan(15)
    await expect
      .poll(() => {
        const rows = savedMapPositions(userData)
        return rows.map((row) => [row.text, Math.round(row.x), Math.round(row.y)])
      })
      .toEqual([['Eggs', Math.round(afterFirst.x), Math.round(afterFirst.y)]])

    await dragBox(page, (await nodeRects(page))[EGGS] as Box, 20, 20)
    await waitForMapSettled(page)
    const afterSecond = await flowPoint(page, EGGS)
    await expect
      .poll(() => savedMapPositions(userData).map((row) => Math.round(row.x)))
      .toEqual([Math.round(afterSecond.x)])
    expect(savedMapPositions(userData), 'the second drag updates the same row').toHaveLength(1)

    // One Ctrl+Z steps back over the second drag, on the canvas and in the database.
    await page.keyboard.press(`${modifier}+Z`)
    await expect
      .poll(async () => Math.round((await flowPoint(page, EGGS)).x))
      .toBe(Math.round(afterFirst.x))
    await expect.poll(() => savedX(userData, EGGS)).toBe(Math.round(afterFirst.x))

    // The undone position is what a restart brings back.
    const again = await restartOnDay4(app, userData)
    app = again.app
    page = again.page
    await openMapView(page, 3)
    const kept = await flowPoint(page, EGGS)
    expect(Math.abs(kept.x - afterFirst.x)).toBeLessThan(6)
    expect(Math.abs(kept.y - afterFirst.y)).toBeLessThan(6)
  } finally {
    await closeApp(app, userData)
  }
})

test('re-arrange moves placed nodes back into columns and undoes as one step', async () => {
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day1 } })
  let app = opened.app
  let page = opened.page
  let userData = opened.userData
  try {
    await seedNotebook(app, userData)
    const restarted = await launchApp(userData, { env: { BRANCHLOG_NOW: day4iso } })
    app = restarted.app
    page = restarted.page
    userData = restarted.userData

    await openMapView(page, 3)
    const laid = { eggs: await flowPoint(page, EGGS), bread: await flowPoint(page, BREAD) }
    await dragBox(page, (await nodeRects(page))[EGGS] as Box, 150, 90)
    await dragBox(page, (await nodeRects(page))[BREAD] as Box, -60, 120)
    await waitForMapSettled(page)
    const dragged = { eggs: await flowPoint(page, EGGS), bread: await flowPoint(page, BREAD) }
    expect(dragged.eggs.x - laid.eggs.x).toBeGreaterThan(30)
    await expect.poll(() => savedX(userData, EGGS)).toBe(Math.round(dragged.eggs.x))
    await expect.poll(() => savedX(userData, BREAD)).toBe(Math.round(dragged.bread.x))

    await page.getByRole('button', { name: 'Re-arrange' }).click()
    await expect
      .poll(async () => Math.round((await flowPoint(page, EGGS)).x))
      .toBe(Math.round(laid.eggs.x))
    await expect
      .poll(async () => Math.round((await flowPoint(page, BREAD)).x))
      .toBe(Math.round(laid.bread.x))
    await expect.poll(() => savedX(userData, EGGS)).toBe(Math.round(laid.eggs.x))
    await expect.poll(() => savedX(userData, BREAD)).toBe(Math.round(laid.bread.x))

    // One undo step brings both placed nodes back, not just the last one touched.
    await page.keyboard.press(`${modifier}+Z`)
    await expect
      .poll(async () => Math.round((await flowPoint(page, EGGS)).x))
      .toBe(Math.round(dragged.eggs.x))
    await expect
      .poll(async () => Math.round((await flowPoint(page, BREAD)).x))
      .toBe(Math.round(dragged.bread.x))
    await expect.poll(() => savedX(userData, EGGS)).toBe(Math.round(dragged.eggs.x))
    await expect.poll(() => savedX(userData, BREAD)).toBe(Math.round(dragged.bread.x))
  } finally {
    await closeApp(app, userData)
  }
})

test('expanding after a drag keeps placed nodes in place and spreads copies without overlaps', async () => {
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day1 } })
  let app = opened.app
  let page = opened.page
  let userData = opened.userData
  try {
    await seedNotebook(app, userData)
    const restarted = await launchApp(userData, { env: { BRANCHLOG_NOW: day4iso } })
    app = restarted.app
    page = restarted.page
    userData = restarted.userData

    await openMapView(page, 3)
    await fitMap(page)
    const before = await nodeRects(page)
    // Up and right, away from the branch Eggs sits below: a drag the person aims at another pill would
    // leave that overlap standing, and this test is about what the copies of one chain do.
    await dragBox(page, before[MILK_D1] as Box, 120, -60)
    await waitForMapSettled(page)
    const milkFlow = await flowPoint(page, MILK_D1)
    const eggsFlow = await flowPoint(page, EGGS)
    const breadFlow = await flowPoint(page, BREAD)

    await nodeById(page, MILK_D1).getByRole('button', { name: /Carried across 3 days/ }).click()
    // The copies are new nodes the collapsed view never needed to show, so the map is fitted again
    // before they are read. A fit moves the screen box and no node, and every comparison below is in
    // flow coordinates, which a fit cannot change.
    await fitMap(page)
    await expect(page.locator('.react-flow__node')).toHaveCount(5)
    const d1Flow = await flowPoint(page, MILK_D1)
    const d2Flow = await flowPoint(page, MILK_D2)
    const d4Flow = await flowPoint(page, MILK_D4)
    expect(Math.abs((await flowPoint(page, EGGS)).x - eggsFlow.x)).toBeLessThan(2)
    expect(Math.abs((await flowPoint(page, EGGS)).y - eggsFlow.y)).toBeLessThan(2)
    expect(Math.abs((await flowPoint(page, BREAD)).x - breadFlow.x)).toBeLessThan(2)
    // The spot the chain held is handed to its latest copy, and nothing that was placed is moved.
    expect(Math.abs(d4Flow.x - milkFlow.x)).toBeLessThan(2)
    expect(Math.abs(d4Flow.y - milkFlow.y)).toBeLessThan(2)
    // The copies the chain came from trail left of the held one, oldest furthest away.
    expect(d1Flow.x).toBeLessThan(d2Flow.x)
    expectNoOverlaps(await nodeRects(page), await nodeLabels(page))
    expect(savedMapPositions(userData)).toHaveLength(1)
  } finally {
    await closeApp(app, userData)
  }
})

test('show carried copies is a setting: it persists across a restart', async () => {
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day1 } })
  let app = opened.app
  let page = opened.page
  let userData = opened.userData
  try {
    await seedNotebook(app, userData)
    const restarted = await launchApp(userData, { env: { BRANCHLOG_NOW: day4iso } })
    app = restarted.app
    page = restarted.page
    userData = restarted.userData

    await openMap(page)
    const setting = page.getByRole('switch', { name: 'Show carried copies' })
    await expect(setting).toHaveAttribute('aria-checked', 'false')
    await setting.click()
    await expect(setting).toHaveAttribute('aria-checked', 'true')
    await expect.poll(() => settingValue(userData, 'mapExpandChains')).toBe('1')
    await fitMap(page)
    await expect(page.locator('.react-flow__node')).toHaveCount(5)
    await expect(nodeById(page, MILK_D4)).toBeVisible()

    const again = await restartOnDay4(app, userData)
    app = again.app
    page = again.page
    await openMap(page)
    await expect(page.getByRole('switch', { name: 'Show carried copies' })).toHaveAttribute('aria-checked', 'true')
    await fitMap(page)
    await expect(page.locator('.react-flow__node')).toHaveCount(5)
    await expect(nodeById(page, MILK_D2).getByRole('button', { name: /Carried across 3 days/ })).toHaveCount(0)

    await page.getByRole('switch', { name: 'Show carried copies' }).click()
    await expect.poll(() => settingValue(userData, 'mapExpandChains')).toBe('0')
    await expect(nodeById(page, MILK_D1).getByRole('button', { name: /Carried across 3 days/ })).toHaveText('3 days')
  } finally {
    await closeApp(app, userData)
  }
})

test('nodes show the derived chain states: the final state collapsed, finished-later and dropped when expanded', async () => {
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day1 } })
  let app = opened.app
  let page = opened.page
  let userData = opened.userData
  try {
    await seedNotebook(app, userData)
    const restarted = await launchApp(userData, { env: { BRANCHLOG_NOW: day4iso } })
    app = restarted.app
    page = restarted.page
    userData = restarted.userData

    await openMap(page)
    const milk = nodeById(page, MILK_D1)
    await expect(milk.locator('.map-node-date')).toHaveText('Nov 1 – Nov 4')
    await expect(nodeStateById(page, MILK_D1)).toHaveAttribute('data-state', 'open')
    await page.getByRole('button', { name: 'Back' }).click()

    // Letting one earlier copy go is read backward without rewriting that copy. It has to happen
    // while the copy is still open: a closed chain offers no let-go control on its earlier days.
    // A resume only re-runs the carry, so the jump is followed by the day controls it rolled past.
    await jumpTo(app, page, day2iso)
    await page.getByRole('button', { name: 'Previous day' }).click()
    await page.getByRole('button', { name: 'Previous day' }).click()
    await expect(heading(page)).toHaveText('Today')
    await taskRow(page, 'Milk').hover()
    await taskRow(page, 'Milk').getByRole('button', { name: "Let go (won't carry over)" }).click()
    await expect.poll(() => savedChainColumn(userData, 'droppedAt')).toEqual([null, day2Key, null])

    // Finishing the latest copy closes the chain, and the collapsed node shows that final state.
    await jumpTo(app, page, day4iso)
    await page.getByRole('button', { name: 'Next day' }).click()
    await page.getByRole('button', { name: 'Next day' }).click()
    await expect(heading(page)).toHaveText('Today')
    await taskRow(page, 'Milk').getByRole('checkbox', { name: 'Mark task done' }).click()
    await expect.poll(() => savedChainColumn(userData, 'dateCompleted')).toEqual([null, null, day4Key])
    await openMap(page)
    await expect(nodeStateById(page, MILK_D1)).toHaveAttribute('data-state', 'done')

    await page.getByRole('switch', { name: 'Show carried copies' }).click()
    // The copies land in date columns the collapsed view never needed to show.
    await fitMap(page)
    const first = nodeStateById(page, MILK_D1)
    await expect(first).toHaveAttribute('data-state', 'finished-later')
    await expect(first.locator('.map-node-mark[data-mark="finished-later"]')).toHaveAttribute(
      'title',
      'Finished Nov 4',
    )
    const middle = nodeStateById(page, MILK_D2)
    await expect(middle).toHaveAttribute('data-state', 'dropped')
    await expect(middle.locator('.map-node-mark[data-mark="dropped"]')).toHaveAttribute('title', 'Let go on Nov 2')
    expect(
      await middle.locator('.map-node-text').evaluate((element) =>
        getComputedStyle(element).getPropertyValue('text-decoration-line'),
      ),
    ).toBe('line-through')
    expect(await middle.locator('.map-node-text').evaluate((element) => getComputedStyle(element).color)).toBe(
      await tokenColor(page, '--dropped'),
    )
    await expect(nodeStateById(page, MILK_D4)).toHaveAttribute('data-state', 'done')
  } finally {
    await closeApp(app, userData)
  }
})

test('clicking a node opens the day it belongs to, and the chain opens its latest copy', async () => {
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day1 } })
  let app = opened.app
  let page = opened.page
  let userData = opened.userData
  try {
    await seedNotebook(app, userData)
    const restarted = await launchApp(userData, { env: { BRANCHLOG_NOW: day4iso } })
    app = restarted.app
    page = restarted.page
    userData = restarted.userData

    await openMapView(page, 3)
    const eggs = (await nodeRects(page))[EGGS] as Box
    await page.mouse.click(eggs.x + eggs.width / 2, eggs.y + eggs.height / 2)
    await expect(heading(page)).toHaveText('Monday, November 2')
    await expect.poll(() => activeTaskId(page)).toBe(EGGS)
    await expect(page.locator('[data-task-text]').first()).toHaveText('Milk')

    await openMapView(page, 3)
    const milk = (await nodeRects(page))[MILK_D1] as Box
    await page.mouse.click(milk.x + milk.width / 2, milk.y + milk.height / 2)
    // The chain opens on its latest copy, which is the seeded current day, so the header says Today.
    await expect(heading(page)).toHaveText('Today')
    await expect.poll(() => activeTaskId(page)).toBe(MILK_D4)
  } finally {
    await closeApp(app, userData)
  }
})

test('the map pans with the pane, zooms with ctrl+wheel, and never zooms the window', async () => {
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day1 } })
  let app = opened.app
  let page = opened.page
  let userData = opened.userData
  try {
    await seedNotebook(app, userData)
    const restarted = await launchApp(userData, { env: { BRANCHLOG_NOW: day4iso } })
    app = restarted.app
    page = restarted.page
    userData = restarted.userData

    await openMapView(page, 3)
    const point = await emptyPoint(page)
    const before = await viewport(page)
    await page.mouse.move(point.x, point.y)
    await page.mouse.down()
    await page.mouse.move(point.x - 140, point.y - 80, { steps: 8 })
    await page.mouse.up()
    const panned = await viewport(page)
    expect(panned.x).toBeLessThan(before.x - 40)
    expect(panned.zoom).toBeCloseTo(before.zoom, 2)

    await page.mouse.wheel(0, -240)
    const plain = await viewport(page)
    expect(plain.zoom).toBeCloseTo(panned.zoom, 2)

    await ctrlWheel(page, point, -240)
    const zoomed = await viewport(page)
    expect(zoomed.zoom).toBeGreaterThan(panned.zoom + 0.05)

    const scale = await page.evaluate(() => window.visualViewport?.scale ?? 0)
    const factor = await app.evaluate(
      ({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.getZoomFactor() ?? 0,
    )
    expect(scale).toBe(1)
    expect(factor).toBe(1)

    for (let step = 0; step < 12; step += 1) await ctrlWheel(page, point, -480)
    expect((await viewport(page)).zoom).toBeLessThanOrEqual(2.001)
  } finally {
    await closeApp(app, userData)
  }
})

// A trackpad pinch reaches the page as a wheel event carrying ctrlKey. Playwright's mouse.wheel
// does not attach the Control modifier, so the gesture is dispatched the way canvas-pan.spec.ts
// proves the canvas accepts it.
async function ctrlWheel(page: Page, point: { x: number; y: number }, deltaY: number): Promise<void> {
  await page.evaluate(({ x, y, delta }) => {
    const element = document.elementFromPoint(x, y)
    if (!element) throw new Error('No wheel target')
    element.dispatchEvent(
      new WheelEvent('wheel', {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
        deltaY: delta,
        ctrlKey: true,
      }),
    )
  }, { x: point.x, y: point.y, delta: deltaY })
}

async function viewport(page: Page): Promise<{ x: number; y: number; zoom: number }> {
  return page.evaluate(() => {
    const node = document.querySelector('.react-flow__viewport')
    if (!(node instanceof HTMLElement)) throw new Error('Missing viewport')
    const transform = node.style.transform
    const move = /translate(?:3d)?\(\s*([-\d.]+)px,\s*([-\d.]+)px/.exec(transform)
    const zoom = /scale\(\s*([-\d.]+)\s*\)/.exec(transform)
    if (!move || !zoom) throw new Error(`Unexpected transform ${transform}`)
    return { x: Number(move[1]), y: Number(move[2]), zoom: Number(zoom[1]) }
  })
}

async function emptyPoint(page: Page): Promise<{ x: number; y: number }> {
  const point = await page.evaluate(() => {
    const pane = document.querySelector('.react-flow__pane')
    if (!pane) return null
    const rect = pane.getBoundingClientRect()
    for (let y = rect.top + 48; y < rect.bottom - 32; y += 28) {
      for (let x = rect.left + 20; x < rect.right - 20; x += 36) {
        const el = document.elementFromPoint(x, y)
        if (!el) continue
        if (
          el.closest(
            '.react-flow__node, .react-flow__attribution, .map-toolbar, .map-legend, .map-minimap, .map-controls, .map-note',
          )
        ) {
          continue
        }
        if (el.closest('.react-flow__pane, .react-flow__renderer')) return { x, y }
      }
    }
    return null
  })
  if (!point) throw new Error('No empty canvas point')
  return point
}

test('Ctrl+K finds a task on the map, and arrows and Enter move around', async () => {
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day1 } })
  let app = opened.app
  let page = opened.page
  let userData = opened.userData
  try {
    await seedNotebook(app, userData)
    const restarted = await launchApp(userData, { env: { BRANCHLOG_NOW: day4iso } })
    app = restarted.app
    page = restarted.page
    userData = restarted.userData

    await openMap(page)
    await setTimeline(page)
    await fitMap(page)
    await expect(page.locator('.react-flow__node')).toHaveCount(3)
    await page.keyboard.press(`${modifier}+K`)
    const dialog = page.getByRole('dialog', { name: 'Find a task on the map' })
    await expect(dialog).toBeVisible()
    await expect(page.getByRole('option')).toHaveCount(5)
    await page.getByRole('textbox', { name: 'Search tasks on the map' }).fill('bread')
    await expect(page.getByRole('option', { name: /^Bread/ })).toHaveCount(1)
    await page.keyboard.press('Enter')
    await expect(dialog).toHaveCount(0)
    await expect.poll(() => activeNodeId(page)).toBe(BREAD)

    // Left and right follow the links.
    await page.keyboard.press('ArrowLeft')
    await expect.poll(() => activeNodeId(page)).toBe(EGGS)
    await page.keyboard.press('ArrowLeft')
    await expect.poll(() => activeNodeId(page)).toBe(MILK_D1)
    await page.keyboard.press('Enter')
    await expect(heading(page)).toHaveText('Today')
    await expect.poll(() => activeTaskId(page)).toBe(MILK_D4)

    await openMap(page)
    await page.getByRole('switch', { name: 'Show carried copies' }).click()
    await fitMap(page)
    await expect(page.locator('.react-flow__node')).toHaveCount(5)
    await page.getByRole('button', { name: 'Re-arrange' }).click()
    await page.getByRole('button', { name: 'Fit' }).click()
    const laid = await nodeRects(page)
    const top = laid[EGGS]!.y <= laid[MILK_D2]!.y ? EGGS : MILK_D2
    const below = top === EGGS ? MILK_D2 : EGGS

    // Up and down walk the same date column.
    await focusNode(page, top)
    await page.keyboard.press('ArrowDown')
    await expect.poll(() => activeNodeId(page)).toBe(below)
    await page.keyboard.press('ArrowUp')
    await expect.poll(() => activeNodeId(page)).toBe(top)

    // A branch link wins over a carry link leaving the same node, and a copy follows its carry.
    await focusNode(page, MILK_D1)
    await page.keyboard.press('ArrowRight')
    await expect.poll(() => activeNodeId(page)).toBe(EGGS)
    await focusNode(page, MILK_D2)
    await page.keyboard.press('ArrowRight')
    await expect.poll(() => activeNodeId(page)).toBe(MILK_D4)
  } finally {
    await closeApp(app, userData)
  }
})

interface TopicRow {
  id: string
  name: string
  color: string
}

function savedTopics(userData: string): TopicRow[] {
  const rows: TopicRow[] = []
  seedDb(userData, (db) => {
    rows.push(...(db.prepare(`SELECT id, name, color FROM topics ORDER BY name`).all() as TopicRow[]))
  })
  return rows
}

function savedTopicLinks(userData: string): string[] {
  const rows: { chainId: string; topicId: string }[] = []
  seedDb(userData, (db) => {
    rows.push(...(db.prepare(`SELECT chainId, topicId FROM chainTopics ORDER BY chainId`).all() as typeof rows))
  })
  return rows.map((row) => `${row.chainId}->${row.topicId}`)
}

function savedTopicPositions(userData: string): { topicId: string; x: number; y: number }[] {
  const rows: { topicId: string; x: number; y: number }[] = []
  seedDb(userData, (db) => {
    rows.push(...(db.prepare(`SELECT topicId, x, y FROM topicPositions ORDER BY topicId`).all() as typeof rows))
  })
  return rows
}

// The right-click path is the only way to reach an assignment, so every topic test opens it the same way.
async function openAssignDialog(page: Page, id: string): Promise<Locator> {
  await nodeById(page, id).click({ button: 'right' })
  const dialog = page.getByRole('dialog', { name: 'Add to topic' })
  await expect(dialog).toBeVisible()
  return dialog
}

test('a topic gathers its chains into a hub, and one undo takes the whole write back', async () => {
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day1 } })
  let app = opened.app
  let page = opened.page
  let userData = opened.userData
  try {
    await seedNotebook(app, userData)
    const restarted = await launchApp(userData, { env: { BRANCHLOG_NOW: day4iso } })
    app = restarted.app
    page = restarted.page
    userData = restarted.userData

    await openMapView(page, 3)
    const assign = await openAssignDialog(page, MILK_D1)
    await assign.getByRole('textbox', { name: 'New topic name' }).fill('Groceries')
    await assign.getByRole('button', { name: 'Create topic' }).click()
    await expect(assign).toHaveCount(0)

    const topics = savedTopics(userData)
    expect(topics).toEqual([{ id: topics[0]!.id, name: 'Groceries', color: 'accent-dot' }])
    await expect.poll(() => savedTopicLinks(userData)).toEqual([`${MILK_D1}->${topics[0]!.id}`])

    // A hub lands at the left of the mind map, outside the view the three rows needed, so fit brings it in.
    await fitMap(page)
    await expect(page.locator('.react-flow__node')).toHaveCount(4)
    const hub = nodeById(page, `topic-${topics[0]!.id}`)
    await expect(hub.locator('.map-node-text')).toHaveText('Groceries')
    await expect(hub.locator('.map-node-date')).toHaveText('1 chain')
    await expect(page.locator('.react-flow__edge.map-edge-topic')).toHaveCount(1)
    const boxes = await nodeRects(page)
    expect(boxes[`topic-${topics[0]!.id}`]!.x).toBeLessThan(boxes[MILK_D1]!.x)
    await expect.poll(() => savedMapPositions(userData)).toHaveLength(0)

    await page.keyboard.press(`${modifier}+Z`)
    await expect(page.locator('.react-flow__node')).toHaveCount(3)
    await expect.poll(() => savedTopics(userData)).toEqual([])
    await expect.poll(() => savedTopicLinks(userData)).toEqual([])
  } finally {
    await closeApp(app, userData)
  }
})

test('the hub dialog renames and recolors its topic, and deleting it only unlinks the chains', async () => {
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day1 } })
  let app = opened.app
  let page = opened.page
  let userData = opened.userData
  try {
    await seedNotebook(app, userData)
    const restarted = await launchApp(userData, { env: { BRANCHLOG_NOW: day4iso } })
    app = restarted.app
    page = restarted.page
    userData = restarted.userData

    await openMapView(page, 3)
    const assign = await openAssignDialog(page, MILK_D1)
    await assign.getByRole('textbox', { name: 'New topic name' }).fill('Groceries')
    await assign.getByRole('button', { name: 'Create topic' }).click()
    const topicId = savedTopics(userData)[0]!.id
    const hub = nodeById(page, `topic-${topicId}`)
    await fitMap(page)
    await expect(page.locator('.react-flow__node')).toHaveCount(4)

    await hub.click()
    const edit = page.getByRole('dialog', { name: 'Topic' })
    await expect(edit).toBeVisible()
    await expect(edit.getByRole('textbox', { name: 'Topic name' })).toHaveValue('Groceries')
    await edit.getByRole('textbox', { name: 'Topic name' }).fill('Errands')
    await edit.getByRole('group', { name: 'Topic color' }).getByRole('button', { name: 'Carried' }).click()
    await edit.getByRole('button', { name: 'Save' }).click()
    await expect(hub.locator('.map-node-text')).toHaveText('Errands')
    await expect.poll(() => savedTopics(userData)).toEqual([{ id: topicId, name: 'Errands', color: 'carried' }])
    const painted = await hub
      .locator('.map-node-topic')
      .evaluate((element) => (element as HTMLElement).style.getPropertyValue('--map-topic-color'))
    expect(painted).toBe('var(--carried)')

    // Bread is a branch of Eggs, so only the milk chain answers to Errands until it is told otherwise.
    await nodeById(page, EGGS).click({ button: 'right' })
    const second = page.getByRole('dialog', { name: 'Add to topic' })
    await expect(second).toBeVisible()
    await second.getByRole('button', { name: 'Errands' }).click()
    await expect.poll(() => savedTopicLinks(userData).length).toBe(2)
    await expect(hub.locator('.map-node-date')).toHaveText('2 chains')

    await hub.click()
    const third = page.getByRole('dialog', { name: 'Topic' })
    await expect(third.getByRole('paragraph')).toHaveText('2 chains attached. Deleting the topic only unlinks them.')
    await third.getByRole('button', { name: 'Delete topic' }).click()
    await expect(page.locator('.map-node-topic')).toHaveCount(0)
    await expect(page.locator('.react-flow__node')).toHaveCount(3)
    await expect.poll(() => savedTopics(userData)).toEqual([])
    await expect.poll(() => savedTopicLinks(userData)).toEqual([])
    expect(savedMapPositions(userData)).toHaveLength(0)
    await expect.poll(() => savedTopicPositions(userData)).toEqual([])
  } finally {
    await closeApp(app, userData)
  }
})

test('the toolbar toggle swaps the mind map for date columns, and the choice survives a restart', async () => {
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day1 } })
  let app = opened.app
  let page = opened.page
  let userData = opened.userData
  try {
    await seedNotebook(app, userData)
    const restarted = await launchApp(userData, { env: { BRANCHLOG_NOW: day4iso } })
    app = restarted.app
    page = restarted.page
    userData = restarted.userData

    await openMapView(page, 3)
    const shape = page.getByRole('group', { name: 'Map shape' })
    await expect(shape.getByRole('button', { name: 'Mind map' })).toHaveAttribute('aria-pressed', 'true')
    await expect(shape.getByRole('button', { name: 'Timeline' })).toHaveAttribute('aria-pressed', 'false')
    await expect(mapRoot(page)).toHaveAttribute('data-map-mode', 'mind')
    await expect(page.locator('.map-date-label:not(.map-unsorted-label)')).toHaveCount(0)
    await expect(page.locator('.map-unsorted-label')).toHaveText(/Unsorted/)

    await shape.getByRole('button', { name: 'Timeline' }).click()
    await expect(mapRoot(page)).toHaveAttribute('data-map-mode', 'timeline')
    await expect.poll(() => settingValue(userData, 'mapLayout')).toBe('timeline')
    await expect(page.locator('.map-date-label:not(.map-unsorted-label)')).toHaveCount(2)
    await expect(page.locator('.map-unsorted-label')).toHaveCount(0)

    const again = await restartOnDay4(app, userData)
    app = again.app
    page = again.page
    await openMap(page)
    await expect(mapRoot(page)).toHaveAttribute('data-map-mode', 'timeline')
    await expect(page.getByRole('group', { name: 'Map shape' }).getByRole('button', { name: 'Timeline' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )

    await page.getByRole('group', { name: 'Map shape' }).getByRole('button', { name: 'Mind map' }).click()
    await expect(mapRoot(page)).toHaveAttribute('data-map-mode', 'mind')
    await expect.poll(() => settingValue(userData, 'mapLayout')).toBe('mind')
    await expect(page.locator('.map-date-label:not(.map-unsorted-label)')).toHaveCount(0)
  } finally {
    await closeApp(app, userData)
  }
})

test('dragging a hub saves one position row, keeps it across a restart, and undoes in one step', async () => {
  const opened = await launchApp('', { env: { BRANCHLOG_NOW: day1 } })
  let app = opened.app
  let page = opened.page
  let userData = opened.userData
  try {
    await seedNotebook(app, userData)
    const restarted = await launchApp(userData, { env: { BRANCHLOG_NOW: day4iso } })
    app = restarted.app
    page = restarted.page
    userData = restarted.userData

    await openMapView(page, 3)
    const assign = await openAssignDialog(page, MILK_D1)
    await assign.getByRole('textbox', { name: 'New topic name' }).fill('Groceries')
    await assign.getByRole('button', { name: 'Create topic' }).click()
    const topicId = savedTopics(userData)[0]!.id
    const hubId = `topic-${topicId}`
    await fitMap(page)

    const start = await flowPoint(page, hubId)
    const before = (await nodeRects(page))[hubId]!
    const savedTasks = savedMapPositions(userData)
    await dragBox(page, before, 96, 48)
    await waitForMapSettled(page)
    const dragged = await flowPoint(page, hubId)
    await expect
      .poll(async () => {
        const [row] = savedTopicPositions(userData)
        return row && Math.abs(row.x - dragged.x) < 1 && Math.abs(row.y - dragged.y) < 1
      })
      .toBe(true)
    expect(Math.abs(dragged.x - start.x)).toBeGreaterThan(10)
    expect(savedMapPositions(userData)).toEqual(savedTasks)

    // The undo stack lives in the page, so this step belongs in the session that made the drag.
    await page.keyboard.press(`${modifier}+Z`)
    await waitForMapSettled(page)
    const undone = await flowPoint(page, hubId)
    expect(Math.abs(undone.x - start.x)).toBeLessThan(2)
    expect(Math.abs(undone.y - start.y)).toBeLessThan(2)
    await expect
      .poll(async () => {
        const [row] = savedTopicPositions(userData)
        return row && Math.abs(row.x - undone.x) < 1 && Math.abs(row.y - undone.y) < 1
      })
      .toBe(true)
    expect(savedMapPositions(userData)).toEqual(savedTasks)

    // What the undo left behind is what the next launch reads.
    const again = await restartOnDay4(app, userData)
    app = again.app
    page = again.page
    await openMap(page)
    await fitMap(page)
    const restored = await flowPoint(page, hubId)
    expect(Math.abs(restored.x - undone.x)).toBeLessThan(2)
    expect(Math.abs(restored.y - undone.y)).toBeLessThan(2)
  } finally {
    await closeApp(app, userData)
  }
})
