import { expect, test, type Page } from '@playwright/test'
import { closeApp, launchApp, modifier } from './launch'
import { startMockLmStudio, type MockLmStudio, type MockServerModel } from './mock-lm-studio'
import { startFakeLms, type FakeLms } from './fake-lms'

const BIG: MockServerModel[] = [
  { id: 'mock-big', state: 'loaded', max_context_length: 262_144, loaded_context_length: 65_536 },
  { id: 'mock-small', state: 'not-loaded', max_context_length: 8_192 },
]

async function openPanel(page: Page): Promise<void> {
  await page.bringToFront()
  await page.keyboard.press(`${modifier}+,`)
  await expect(page.getByRole('complementary', { name: 'AI margin settings' })).toBeVisible()
}

async function setAddress(page: Page, url: string): Promise<void> {
  const field = page.getByRole('textbox', { name: 'LM Studio address' })
  await field.fill(url)
  await field.blur()
}

function host(page: Page) {
  return page.locator('[data-ai-host="true"]')
}

// The panel's reload path is the one thing in the app that runs a program instead of opening a socket,
// so these tests hand main the fake CLI and never the real one.
async function hostAndCli(): Promise<{ mock: MockLmStudio; fake: FakeLms }> {
  const mock = await startMockLmStudio({ serverModels: BIG })
  return { mock, fake: startFakeLms() }
}

async function openBoth() {
  const { mock, fake } = await hostAndCli()
  const launched = await launchApp('', { env: { BRANCHLOG_LMS_BIN: fake.bin } })
  await openPanel(launched.page)
  await setAddress(launched.page, mock.url)
  await expect(host(launched.page).locator('[data-lm-model]')).toHaveText('mock-big')
  return { ...launched, mock, fake }
}

test('the panel reads both context lengths off the host and budgets against the loaded one', async () => {
  const mock = await startMockLmStudio({ serverModels: BIG })
  const { app, page, userData } = await launchApp()
  try {
    await openPanel(page)
    await setAddress(page, mock.url)
    await expect(host(page).locator('[data-lm-model]')).toHaveText('mock-big')
    await expect(host(page)).toContainText('Loaded context: 65,536 · Model maximum: 262,144')
    await expect(host(page).locator('[data-lm-effective]')).toHaveAttribute('data-lm-effective', '65536')
    await expect(host(page).locator('[data-lm-effective]')).toContainText('what LM Studio says')
    await expect(host(page)).toContainText(/of memory, [\d.]+ GiB free right now/)
    expect(mock.requests.some((request) => request.url === '/api/v0/models')).toBe(true)
  } finally {
    await closeApp(app, userData)
    await mock.close()
  }
})

test('a manual number is used below what the host holds and capped above it', async () => {
  const mock = await startMockLmStudio({ serverModels: BIG })
  const { app, page, userData } = await launchApp()
  try {
    await openPanel(page)
    await setAddress(page, mock.url)
    await page.getByRole('radio', { name: 'Use my own number' }).check()
    const field = page.getByRole('spinbutton', { name: 'Tokens to budget' })
    await field.fill('16384')
    await field.blur()
    await expect(host(page).locator('[data-lm-effective]')).toHaveAttribute('data-lm-effective', '16384')
    await expect(host(page).locator('[data-lm-effective]')).toContainText('your number')
    await expect(host(page).locator('[data-lm-overreached]')).toHaveCount(0)

    await field.fill('131072')
    await field.blur()
    await expect(host(page).locator('[data-lm-overreached]')).toBeVisible()
    await expect(host(page).locator('[data-lm-overreached]')).toContainText('65,536')
    await expect(host(page).locator('[data-lm-effective]')).toHaveAttribute('data-lm-effective', '65536')
  } finally {
    await closeApp(app, userData)
    await mock.close()
  }
})

test('the mode and the own number come back after a restart', async () => {
  const mock = await startMockLmStudio({ serverModels: BIG })
  let { app, page, userData } = await launchApp()
  try {
    await openPanel(page)
    await setAddress(page, mock.url)
    await page.getByRole('radio', { name: 'Use my own number' }).check()
    const field = page.getByRole('spinbutton', { name: 'Tokens to budget' })
    await field.fill('12288')
    await field.blur()
    await expect(host(page).locator('[data-lm-effective]')).toHaveAttribute('data-lm-effective', '12288')
    await page.keyboard.press('Escape')
    await closeApp(app, userData, true)

    const next = await launchApp(userData)
    app = next.app
    page = next.page
    await openPanel(page)
    await expect(page.getByRole('radio', { name: 'Use my own number' })).toBeChecked()
    await expect(page.getByRole('spinbutton', { name: 'Tokens to budget' })).toHaveValue('12288')
    await expect(host(page).locator('[data-lm-model]')).toHaveText('mock-big')
    await expect(host(page).locator('[data-lm-effective]')).toHaveAttribute('data-lm-effective', '12288')
  } finally {
    await closeApp(app, userData)
    await mock.close()
  }
})

test('a host that reports no context leaves the panel number in charge and says so', async () => {
  const mock = await startMockLmStudio({ serverModels: [] })
  const { app, page, userData } = await launchApp()
  try {
    await openPanel(page)
    await setAddress(page, mock.url)
    await expect(host(page).locator('[data-ai-host-error]')).toHaveText(
      'This LM Studio build does not report context lengths',
    )
    await expect(host(page).locator('[data-lm-effective]')).toHaveAttribute('data-lm-effective', '8192')
    await expect(host(page).locator('[data-lm-effective]')).toContainText('the number in this panel')
  } finally {
    await closeApp(app, userData)
    await mock.close()
  }
})

test('an address that answers nothing leaves the section readable, not empty', async () => {
  const { app, page, userData } = await launchApp()
  try {
    await openPanel(page)
    await setAddress(page, 'http://127.0.0.1:1/v1')
    await expect(host(page).locator('[data-ai-host-error]')).toBeVisible()
    await expect(host(page).locator('[data-lm-model]')).toHaveText('No model reported')
    await expect(host(page).locator('[data-lm-effective]')).toHaveAttribute('data-lm-effective', '8192')
  } finally {
    await closeApp(app, userData)
  }
})

test('the concurrency comes from the loaded instance, and the reload estimates before it asks', async () => {
  const { app, page, userData, mock, fake } = await openBoth()
  try {
    await expect(host(page).locator('[data-lm-parallel]')).toHaveText('Answering 4 predictions at once.')
    await expect(host(page).locator('[data-lm-ceiling]')).toContainText('· 196,608 of room left')

    await page.getByRole('spinbutton', { name: 'Context tokens' }).fill('131072')
    await page.getByRole('spinbutton', { name: 'Predictions at once' }).fill('2')
    await page.getByRole('button', { name: 'Estimate the memory it needs' }).click()
    await expect(host(page).locator('[data-lm-estimate]')).toContainText('7.81 GiB of memory at 131,072 tokens.')
    expect(fake.args()).toEqual([['ps', '--json'], ['load', 'mock-big', '-c', '131072', '--parallel', '2', '--estimate-only', '-y']])

    await page.getByRole('button', { name: 'Apply' }).click()
    await expect(host(page).locator('[data-lm-confirm]')).toContainText('Reload with 131,072 tokens and 2 at once?')
    await page.getByRole('button', { name: 'Cancel' }).click()
    await expect(host(page).locator('[data-lm-confirm]')).toHaveCount(0)
    expect(fake.args().some((args) => args[1] === 'mock-big' && !args.includes('--estimate-only'))).toBe(false)
  } finally {
    await closeApp(app, userData)
    fake.close()
    await mock.close()
  }
})

test('confirming a reload reports what the server holds after it, and the budget follows', async () => {
  const { app, page, userData, mock, fake } = await openBoth()
  try {
    await page.getByRole('spinbutton', { name: 'Context tokens' }).fill('131072')
    await page.getByRole('spinbutton', { name: 'Predictions at once' }).fill('2')
    await page.getByRole('button', { name: 'Estimate the memory it needs' }).click()
    await expect(host(page).locator('[data-lm-estimate]')).toBeVisible()

    // The load itself is the fake's; this is the server agreeing that it now holds what was asked for.
    mock.setServerModels([
      { id: 'mock-big', state: 'loaded', max_context_length: 262_144, loaded_context_length: 131_072 },
      { id: 'mock-small', state: 'not-loaded', max_context_length: 8_192 },
    ])
    await page.getByRole('button', { name: 'Apply' }).click()
    await page.getByRole('button', { name: 'Confirm reload' }).click()

    await expect(host(page).locator('[data-lm-applied]')).toHaveText('Loaded with 131,072.')
    await expect(host(page).locator('[data-lm-effective]')).toHaveAttribute('data-lm-effective', '131072')
    await expect(host(page).locator('[data-lm-parallel]')).toHaveText('Answering 2 predictions at once.')
    const args = fake.args()
    expect(args.slice(-2)).toEqual([
      ['load', 'mock-big', '-c', '131072', '--parallel', '2', '-y'],
      ['ps', '--json'],
    ])
  } finally {
    await closeApp(app, userData)
    fake.close()
    await mock.close()
  }
})

test('a load the CLI refuses is shown in its words, and offers no Apply', async () => {
  const { app, page, userData, mock, fake } = await openBoth()
  try {
    fake.setMode('notfound')
    await page.getByRole('spinbutton', { name: 'Context tokens' }).fill('131072')
    await page.getByRole('button', { name: 'Estimate the memory it needs' }).click()
    await expect(host(page).locator('[data-lm-load-error]')).toHaveText('Model not found')
    await expect(host(page).getByRole('button', { name: 'Apply' })).toHaveCount(0)
    expect(fake.loaded()).toEqual([
      { contextLength: 65_536, parallel: 4 },
      { contextLength: 8_192, parallel: 4 },
    ])
  } finally {
    await closeApp(app, userData)
    fake.close()
    await mock.close()
  }
})
