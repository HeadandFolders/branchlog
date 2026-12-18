import { expect, test } from '@playwright/test'
import { defaultAiSettings, type AiSettings } from '../src/shared/ai-settings.ts'
import { contextTokensFor, hostInfo, readHostModels } from '../src/main/ai-context-window.ts'
import { startMockLmStudio, type MockLmStudio } from './mock-lm-studio.ts'

const savedNow = process.env.BRANCHLOG_NOW

function settings(over: Partial<AiSettings>): AiSettings {
  return { ...defaultAiSettings(), baseUrl: 'http://127.0.0.1:1/v1', ...over }
}

function hostReads(mock: MockLmStudio): number {
  return mock.requests.filter((request) => request.url === '/api/v0/models').length
}

async function hostReporting(
  serverModels: { id: string; state?: 'loaded' | 'not-loaded'; max_context_length?: number; loaded_context_length?: number }[],
): Promise<MockLmStudio> {
  return startMockLmStudio({ serverModels })
}

test.beforeEach(() => {
  process.env.BRANCHLOG_NOW = '2026-11-13T09:00:00.000Z'
})

test.afterEach(() => {
  if (savedNow === undefined) delete process.env.BRANCHLOG_NOW
  else process.env.BRANCHLOG_NOW = savedNow
})

test('auto budgets against what the host loaded, not the number the row still carries', async () => {
  const mock = await hostReporting([
    { id: 'mock-big', state: 'loaded', max_context_length: 262_144, loaded_context_length: 65_536 },
  ])
  try {
    const read = settings({ baseUrl: mock.url, model: '', modelContextTokens: 8_192 })
    expect(await contextTokensFor(read)).toBe(65_536)
  } finally {
    await mock.close()
  }
})

test('a manual number is honored below what the server holds and capped at it above', async () => {
  const mock = await hostReporting([
    { id: 'mock-big', state: 'loaded', max_context_length: 262_144, loaded_context_length: 65_536 },
  ])
  try {
    const base = { baseUrl: mock.url, model: '', contextMode: 'manual' as const }
    expect(await contextTokensFor(settings({ ...base, modelContextTokens: 16_384 }))).toBe(16_384)
    expect(await contextTokensFor(settings({ ...base, modelContextTokens: 131_072 }))).toBe(65_536)
  } finally {
    await mock.close()
  }
})

test('the model named in the settings is the one measured, not the first line of the list', async () => {
  const mock = await hostReporting([
    { id: 'mock-first', state: 'loaded', max_context_length: 8_192, loaded_context_length: 8_192 },
    { id: 'mock-second', state: 'loaded', max_context_length: 131_072, loaded_context_length: 32_768 },
  ])
  try {
    expect(await contextTokensFor(settings({ baseUrl: mock.url, model: 'mock-second' }))).toBe(32_768)
    expect(await contextTokensFor(settings({ baseUrl: mock.url, model: '' }))).toBe(8_192)
  } finally {
    await mock.close()
  }
})

test('a host that says nothing about context, or nothing at all, leaves the row in charge', async () => {
  const silent = await hostReporting([])
  try {
    expect(await contextTokensFor(settings({ baseUrl: silent.url, model: '' }))).toBe(8_192)
    expect((await readHostModels(silent.url, true)).message).toBe('This LM Studio build does not report context lengths')
  } finally {
    await silent.close()
  }
  const gone = settings({ baseUrl: 'http://127.0.0.1:1/v1', model: '' })
  expect(await contextTokensFor(gone)).toBe(8_192)
  const info = await hostInfo('http://127.0.0.1:1/v1', true)
  expect(info.ok).toBe(false)
  expect(info.models).toEqual([])
  expect(info.message).not.toBe('')
  expect(info.totalMemoryBytes).toBeGreaterThan(0)
  expect(info.freeMemoryBytes).toBeGreaterThan(0)
})

test('one read per cache window, and a forced read is the only thing that asks again', async () => {
  const mock = await hostReporting([
    { id: 'mock-big', state: 'loaded', max_context_length: 262_144, loaded_context_length: 65_536 },
  ])
  try {
    const read = settings({ baseUrl: mock.url, model: '' })
    await Promise.all([contextTokensFor(read), contextTokensFor(read), contextTokensFor(read)])
    expect(hostReads(mock)).toBe(1)
    await contextTokensFor(read)
    expect(hostReads(mock)).toBe(1)
    await readHostModels(mock.url, true)
    expect(hostReads(mock)).toBe(2)
  } finally {
    await mock.close()
  }
})

test('a fifteen second old read is not still the truth after midnight of the cache', async () => {
  const mock = await hostReporting([
    { id: 'mock-big', state: 'loaded', max_context_length: 262_144, loaded_context_length: 65_536 },
  ])
  try {
    const read = settings({ baseUrl: mock.url, model: '' })
    expect(await contextTokensFor(read)).toBe(65_536)
    expect(hostReads(mock)).toBe(1)
    process.env.BRANCHLOG_NOW = '2026-11-13T09:00:16.000Z'
    expect(await contextTokensFor(read)).toBe(65_536)
    expect(hostReads(mock)).toBe(2)
  } finally {
    await mock.close()
  }
})

test('a reload that changes the context is the only way the number moves upward', async () => {
  const mock = await hostReporting([
    { id: 'mock-big', state: 'loaded', max_context_length: 262_144, loaded_context_length: 65_536 },
  ])
  try {
    const read = settings({ baseUrl: mock.url, model: '', contextMode: 'manual', modelContextTokens: 16_384 })
    expect(await contextTokensFor(read)).toBe(16_384)
    expect(await contextTokensFor({ ...read, contextMode: 'auto' })).toBe(65_536)
  } finally {
    await mock.close()
  }
})
