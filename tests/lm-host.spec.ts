import { expect, test } from '@playwright/test'
import {
  effectiveContextTokens,
  formatGib,
  formatTokenCount,
  isLmHostInfo,
  parseLmModelList,
  pickLmModel,
  type LmModelInfo,
} from '../src/shared/lm-host'

const LOADED: LmModelInfo = {
  id: 'qwen3.5-4b-3d-coder',
  loaded: true,
  maxContextTokens: 262_144,
  loadedContextTokens: 65_536,
}

// The shape one running LM Studio answered with on 2026-11-13, cut to the fields the app reads.
const HOST_PAYLOAD = {
  data: [
    {
      id: 'qwen3.5-4b-3d-coder',
      object: 'model',
      type: 'vlm',
      state: 'loaded',
      max_context_length: 262_144,
      loaded_context_length: 65_536,
      capabilities: ['tool_use'],
    },
    { id: 'google/gemma-3n-e4b', object: 'model', type: 'llm', state: 'not-loaded', max_context_length: 32_768 },
    { id: 'nvidia/nemotron-3-nano-4b', object: 'model', type: 'llm', state: 'not-loaded', max_context_length: 1_048_576 },
  ],
}

test('the host read keeps the id, the state and both context lengths', () => {
  expect(parseLmModelList(HOST_PAYLOAD)).toEqual([
    LOADED,
    { id: 'google/gemma-3n-e4b', loaded: false, maxContextTokens: 32_768, loadedContextTokens: null },
    { id: 'nvidia/nemotron-3-nano-4b', loaded: false, maxContextTokens: 1_048_576, loadedContextTokens: null },
  ])
})

test('an entry the server described badly is skipped rather than half-read', () => {
  const parsed = parseLmModelList({
    data: [
      { id: '', state: 'loaded', loaded_context_length: 4096 },
      { state: 'loaded' },
      'mock-model',
      null,
      { id: 'good', state: 'loaded', loaded_context_length: 0, max_context_length: -1 },
      { id: 'fractional', state: 'loaded', loaded_context_length: 4096.5 },
      { id: 'absent', object: 'model' },
    ],
  })
  expect(parsed).toEqual([
    { id: 'good', loaded: true, maxContextTokens: null, loadedContextTokens: null },
    { id: 'fractional', loaded: true, maxContextTokens: null, loadedContextTokens: null },
    { id: 'absent', loaded: false, maxContextTokens: null, loadedContextTokens: null },
  ])
})

test('a payload that is not a model list reads as no models', () => {
  for (const junk of [null, undefined, {}, { data: 'no' }, 42, []]) {
    expect(parseLmModelList(junk)).toEqual([])
  }
})

test('the model the request will go to is the typed one, then the first loaded one', () => {
  const models = parseLmModelList(HOST_PAYLOAD)
  expect(pickLmModel(models, 'google/gemma-3n-e4b')?.id).toBe('google/gemma-3n-e4b')
  expect(pickLmModel(models, '')?.id).toBe('qwen3.5-4b-3d-coder')
  expect(pickLmModel(models, 'a-name-that-was-typed-wrong')?.id).toBe('qwen3.5-4b-3d-coder')
  const nothingLoaded = models.map((model) => ({ ...model, loaded: false }))
  expect(pickLmModel(nothingLoaded, '')?.id).toBe('qwen3.5-4b-3d-coder')
  expect(pickLmModel([], '')).toBeNull()
})

test('auto follows the server, and a number can only ever ask for less', () => {
  expect(effectiveContextTokens({ mode: 'auto', setting: 8_192, detected: 65_536 })).toBe(65_536)
  expect(effectiveContextTokens({ mode: 'manual', setting: 16_384, detected: 65_536 })).toBe(16_384)
  expect(effectiveContextTokens({ mode: 'manual', setting: 131_072, detected: 65_536 })).toBe(65_536)
})

test('with nothing reported the typed number is the whole answer', () => {
  expect(effectiveContextTokens({ mode: 'auto', setting: 8_192, detected: null })).toBe(8_192)
  expect(effectiveContextTokens({ mode: 'manual', setting: 32_768, detected: null })).toBe(32_768)
})

test('memory reads in GiB and token counts read in groups', () => {
  expect(formatGib(3_384_372_864)).toBe('3.15 GiB')
  expect(formatGib(16_867_841_280)).toBe('15.71 GiB')
  expect(formatGib(0)).toBe('0.00 GiB')
  expect(formatGib(-5)).toBe('0.00 GiB')
  expect(formatTokenCount(8_192)).toBe('8,192')
  expect(formatTokenCount(1_048_576)).toBe('1,048,576')
  expect(formatTokenCount(0)).toBe('0')
})

test('the bridge only hands the page a host read of the shape main sends', () => {
  const good = {
    ok: true,
    message: '',
    models: [LOADED],
    totalMemoryBytes: 16_867_841_280,
    freeMemoryBytes: 6_000_000_000,
  }
  expect(isLmHostInfo(good)).toBe(true)
  expect(isLmHostInfo({ ...good, ok: 'true' })).toBe(false)
  expect(isLmHostInfo({ ...good, models: [{ id: 'x' }] })).toBe(false)
  expect(isLmHostInfo({ ...good, totalMemoryBytes: -1 })).toBe(false)
  expect(isLmHostInfo({ ...good, freeMemoryBytes: undefined })).toBe(false)
  expect(isLmHostInfo(null)).toBe(false)
  expect(isLmHostInfo('http://localhost:1234')).toBe(false)
})
