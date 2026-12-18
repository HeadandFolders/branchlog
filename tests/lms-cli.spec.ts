import path from 'node:path'
import { expect, test } from '@playwright/test'
import {
  PARALLEL_RANGE,
  parseLmsEstimate,
  parseLmsInstances,
  readBackInstance,
  formatGib,
  isModelKey,
} from '../src/shared/lm-host.ts'
import { parseLmsLoadInput } from '../src/main/ai-validate.ts'
import { applyLoad, estimateLoad, readInstances } from '../src/main/lms-cli.ts'
import { startMockLmStudio, type MockLmStudio } from './mock-lm-studio.ts'
import { ESTIMATE_TEXT, NOT_FOUND_TEXT, PS_JSON, startFakeLms, type FakeLms } from './fake-lms.ts'

const savedNow = process.env.BRANCHLOG_NOW
const savedBin = process.env.BRANCHLOG_LMS_BIN

test.beforeEach(() => {
  process.env.BRANCHLOG_NOW = '2026-11-13T09:00:00.000Z'
})

test.afterEach(() => {
  if (savedNow === undefined) delete process.env.BRANCHLOG_NOW
  else process.env.BRANCHLOG_NOW = savedNow
  if (savedBin === undefined) delete process.env.BRANCHLOG_LMS_BIN
  else process.env.BRANCHLOG_LMS_BIN = savedBin
})

// Every runner test needs both halves of a real host: the server that says which models exist and what
// each can hold, and the CLI that is the only thing that can change them.
async function hostAndFake(): Promise<{ mock: MockLmStudio; fake: FakeLms }> {
  const mock = await startMockLmStudio({
    serverModels: [
      { id: 'mock-big', state: 'loaded', max_context_length: 262_144, loaded_context_length: 65_536 },
      { id: 'mock-small', state: 'not-loaded', max_context_length: 8_192 },
    ],
  })
  const fake = startFakeLms()
  process.env.BRANCHLOG_LMS_BIN = fake.bin
  return { mock, fake }
}

async function closeAll(mock: MockLmStudio, fake: FakeLms): Promise<void> {
  fake.close()
  await mock.close()
}

test('the instance list reads context and parallel off the real output', () => {
  const instances = parseLmsInstances(JSON.parse(PS_JSON))
  expect(instances).toEqual([
    {
      modelKey: 'qwen3.5-4b-3d-coder',
      contextTokens: 65_536,
      maxContextTokens: 262_144,
      parallel: 4,
      sizeBytes: 3_384_372_864,
    },
    {
      modelKey: 'meta-llama-3.1-8b-instruct',
      contextTokens: 8_192,
      maxContextTokens: 131_072,
      parallel: 4,
      sizeBytes: 4_920_739_168,
    },
  ])
})

test('an instance list that is not a list, or holds a nameless row, answers with what it can trust', () => {
  expect(parseLmsInstances(null)).toEqual([])
  expect(parseLmsInstances({ modelKey: 'mock' })).toEqual([])
  expect(parseLmsInstances([{ modelKey: 'mock"ps' }, { modelKey: '' }, { modelKey: 'good' }])).toEqual([
    { modelKey: 'good', contextTokens: null, maxContextTokens: null, parallel: null, sizeBytes: null },
  ])
})

test('the estimate reads the GiB, the context it estimated and the verdict', () => {
  const estimate = parseLmsEstimate(ESTIMATE_TEXT)
  expect(estimate.ok).toBe(true)
  expect(formatGib(estimate.estimatedBytes ?? 0)).toBe('7.81 GiB')
  expect(estimate.contextTokens).toBe(131_072)
  expect(estimate.verdict).toBe('This model may be loaded based on your resource guardrails settings.')
  expect(estimate.message).toBe('')
})

test('the CLI exits 0 when it found no model, so the text is the only answer', () => {
  const estimate = parseLmsEstimate(NOT_FOUND_TEXT)
  expect(estimate.ok).toBe(false)
  expect(estimate.estimatedBytes).toBeNull()
  expect(estimate.message).toBe('Model not found')
})

test('the reload reports what the server holds afterwards, not what was asked for', () => {
  const instances = parseLmsInstances(JSON.parse(PS_JSON))
  expect(readBackInstance(instances, 'mock-big')).toEqual({
    ok: false,
    message: 'LM Studio did not report the model back after the load.',
    contextTokens: null,
    parallel: null,
  })
  const grown = readBackInstance(
    [{ modelKey: 'mock-big', contextTokens: 131_072, maxContextTokens: 262_144, parallel: 2, sizeBytes: 1 }],
    'mock-big',
  )
  expect(grown).toEqual({ ok: true, message: '', contextTokens: 131_072, parallel: 2 })
})

test('a model key is the id the server gave, with no quoting characters in it', () => {
  for (const good of [
    'mock-big',
    'ccore/Qwen3.5-4B-3D-Coder/Qwen3.5-4B-3D-Coder-Q4_K_M.gguf',
    'qwen3.5 4b coder',
  ]) {
    expect(isModelKey(good)).toBe(true)
  }
  for (const bad of [
    '',
    '   ',
    'mock;rm -rf /',
    'mock`ps`',
    'mock\nps',
    '"mock"',
    'mock|ps',
    'x'.repeat(201),
    8192,
    null,
  ]) {
    expect(isModelKey(bad)).toBe(false)
  }
})

test('the load payload is one key and two whole numbers inside their ranges', () => {
  expect(parseLmsLoadInput({ modelKey: 'mock-big', contextTokens: 131_072, parallel: 2 })).toEqual({
    modelKey: 'mock-big',
    contextTokens: 131_072,
    parallel: 2,
  })
  for (const bad of [
    { modelKey: 'mock;ps', contextTokens: 131_072, parallel: 2 },
    { modelKey: 'mock-big', contextTokens: 8192.5, parallel: 2 },
    { modelKey: 'mock-big', contextTokens: PARALLEL_RANGE.min - 1, parallel: 2 },
    { modelKey: 'mock-big', contextTokens: 131_072, parallel: 0 },
    { modelKey: 'mock-big', contextTokens: 131_072, parallel: PARALLEL_RANGE.max + 1 },
    { contextTokens: 131_072, parallel: 2 },
  ]) {
    expect(() => parseLmsLoadInput(bad)).toThrow('Invalid load request')
  }
})

test('an estimate builds the argv with the numbers it was given and nothing else', async () => {
  const { mock, fake } = await hostAndFake()
  try {
    const estimate = await estimateLoad({
      baseUrl: mock.url,
      modelKey: 'mock-big',
      contextTokens: 131_072,
      parallel: 2,
    })
    expect(estimate.ok).toBe(true)
    expect(formatGib(estimate.estimatedBytes ?? 0)).toBe('7.81 GiB')
    expect(fake.args()).toEqual([['load', 'mock-big', '-c', '131072', '--parallel', '2', '--estimate-only', '-y']])
  } finally {
    await closeAll(mock, fake)
  }
})

test('a model the server never reported, or a context over its ceiling, is refused before a process runs', async () => {
  const { mock, fake } = await hostAndFake()
  try {
    const unknown = await estimateLoad({
      baseUrl: mock.url,
      modelKey: 'mock-gone',
      contextTokens: 131_072,
      parallel: 2,
    })
    expect(unknown.ok).toBe(false)
    expect(unknown.message).toBe('LM Studio does not report that model.')

    const tooBig = await estimateLoad({ baseUrl: mock.url, modelKey: 'mock-big', contextTokens: 524_288, parallel: 2 })
    expect(tooBig.ok).toBe(false)
    expect(tooBig.message).toBe('That model holds at most 262,144 tokens.')

    const small = await estimateLoad({ baseUrl: mock.url, modelKey: 'mock-small', contextTokens: 131_072, parallel: 2 })
    expect(small.ok).toBe(false)
    expect(small.message).toBe('That model holds at most 8,192 tokens.')

    expect(fake.args()).toEqual([])
  } finally {
    await closeAll(mock, fake)
  }
})

test('the load writes the same state LM Studio would, and the panel is told what it ended up holding', async () => {
  const { mock, fake } = await hostAndFake()
  try {
    const before = await readInstances()
    expect(before.ok).toBe(true)
    expect(before.instances[0]?.contextTokens).toBe(65_536)

    const applied = await applyLoad({ baseUrl: mock.url, modelKey: 'mock-big', contextTokens: 131_072, parallel: 2 })
    expect(applied.ok).toBe(true)
    expect(applied.contextTokens).toBe(131_072)
    expect(applied.parallel).toBe(2)
    expect(applied.message).toBe('')
    expect(fake.loaded()).toEqual([
      { contextLength: 131_072, parallel: 2 },
      { contextLength: 131_072, parallel: 2 },
    ])

    expect(fake.args()).toEqual([
      ['ps', '--json'],
      ['load', 'mock-big', '-c', '131072', '--parallel', '2', '-y'],
      ['ps', '--json'],
    ])
  } finally {
    await closeAll(mock, fake)
  }
})

test('one reload at a time, and a refused one says which', async () => {
  const { mock, fake } = await hostAndFake()
  try {
    fake.setMode('slow')
    const first = applyLoad({ baseUrl: mock.url, modelKey: 'mock-big', contextTokens: 131_072, parallel: 2 })
    const second = await applyLoad({ baseUrl: mock.url, modelKey: 'mock-big', contextTokens: 262_144, parallel: 1 })
    expect(second.ok).toBe(false)
    expect(second.message).toBe('A load is already running. Wait for it to finish.')
    expect((await first).ok).toBe(true)
  } finally {
    fake.setMode('')
    await closeAll(mock, fake)
  }
})

test('a host that refuses, a CLI that is not there, and a list that is not JSON each say so', async () => {
  const { mock, fake } = await hostAndFake()
  try {
    fake.setMode('fail')
    const failed = await estimateLoad({
      baseUrl: mock.url,
      modelKey: 'mock-big',
      contextTokens: 131_072,
      parallel: 2,
    })
    expect(failed.ok).toBe(false)
    expect(failed.message).toBe('error: could not reach LM Studio')

    fake.setMode('notfound')
    const missing = await estimateLoad({
      baseUrl: mock.url,
      modelKey: 'mock-big',
      contextTokens: 131_072,
      parallel: 2,
    })
    expect(missing.ok).toBe(false)
    expect(missing.message).toBe('Model not found')

    process.env.BRANCHLOG_LMS_BIN = path.join(fake.bin, '..', 'no-such-lms.exe')
    const gone = await readInstances()
    expect(gone.ok).toBe(false)
    expect(gone.message).toContain('was not found at')
  } finally {
    await closeAll(mock, fake)
  }
})
