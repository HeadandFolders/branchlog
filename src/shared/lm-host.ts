// LM Studio's /v1/models reports only ids, so the app cannot budget a prompt against a context it did
// not choose. The v0 endpoint does say, and this is the only place that reads what it says.

export interface LmModelInfo {
  id: string
  loaded: boolean
  maxContextTokens: number | null
  loadedContextTokens: number | null
}

export interface LmHostInfo {
  ok: boolean
  message: string
  models: LmModelInfo[]
  totalMemoryBytes: number
  freeMemoryBytes: number
}

function positiveInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : null
}

export function parseLmModelList(payload: unknown): LmModelInfo[] {
  const data = (payload as { data?: unknown } | null | undefined)?.data
  if (!Array.isArray(data)) return []
  const models: LmModelInfo[] = []
  for (const entry of data) {
    if (typeof entry !== 'object' || entry === null) continue
    const item = entry as Record<string, unknown>
    if (typeof item.id !== 'string' || item.id === '') continue
    models.push({
      id: item.id,
      loaded: item.state === 'loaded',
      maxContextTokens: positiveInt(item.max_context_length),
      loadedContextTokens: positiveInt(item.loaded_context_length),
    })
  }
  return models
}

// The same model the request will go to: the one that was typed, or the first loaded one, which is how
// a blank model field resolves in lm-studio.ts.
export function pickLmModel(models: readonly LmModelInfo[], wantedId: string): LmModelInfo | null {
  const wanted = wantedId.trim()
  if (wanted !== '') {
    const exact = models.find((model) => model.id === wanted)
    if (exact) return exact
  }
  return models.find((model) => model.loaded) ?? models[0] ?? null
}

export interface ContextInput {
  mode: 'auto' | 'manual'
  setting: number
  detected: number | null
}

// Manual can only ever ask for less than the server has allocated: a bigger number is not more headroom,
// it is a request the server truncates or refuses.
export function effectiveContextTokens(input: ContextInput): number {
  const bound = input.detected
  if (bound === null) return input.setting
  return input.mode === 'manual' ? Math.min(input.setting, bound) : bound
}

export function formatGib(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0.00 GiB'
  return `${(bytes / 1024 ** 3).toFixed(2)} GiB`
}

export function formatTokenCount(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens < 0) return '0'
  return Math.trunc(tokens)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

function isModelInfo(value: unknown): value is LmModelInfo {
  if (typeof value !== 'object' || value === null) return false
  const input = value as Record<string, unknown>
  if (typeof input.id !== 'string' || typeof input.loaded !== 'boolean') return false
  for (const key of ['maxContextTokens', 'loadedContextTokens']) {
    const field = input[key]
    if (field !== null && !(typeof field === 'number' && Number.isInteger(field) && field > 0)) return false
  }
  return true
}

export function isLmHostInfo(value: unknown): value is LmHostInfo {
  if (typeof value !== 'object' || value === null) return false
  const input = value as Record<string, unknown>
  if (typeof input.ok !== 'boolean' || typeof input.message !== 'string') return false
  if (!Array.isArray(input.models) || !input.models.every(isModelInfo)) return false
  for (const key of ['totalMemoryBytes', 'freeMemoryBytes']) {
    const field = input[key]
    if (typeof field !== 'number' || !Number.isFinite(field) || field < 0) return false
  }
  return true
}

// --- the lms command line: the only way to change what the server holds ------------------------------
//
// Nothing in the REST API says how many predictions a loaded model runs at once, and nothing in it can
// load a model with a longer context. `lms ps --json` and `lms load` are the only answers, so both the
// number the panel shows and the number it writes come from the CLI.

// A key is the id the server reported, never something typed. The character class is only the first
// line: what makes a load safe is that main matches this key against the model list it just read, and
// the argument vector is built without a shell.
export const MODEL_KEY_MAX_CHARS = 200
const MODEL_KEY_SHAPE = /^[\w.@:/ -]+$/

export function isModelKey(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim() !== '' &&
    value.length <= MODEL_KEY_MAX_CHARS &&
    MODEL_KEY_SHAPE.test(value)
  )
}

export const PARALLEL_RANGE = { min: 1, max: 32 } as const

// What the panel asks for: a model the server already named, a context inside the model's own ceiling,
// and a concurrency the engine will accept. The address is never part of it — main reads its own setting.
export interface LmLoadRequest {
  modelKey: string
  contextTokens: number
  parallel: number
}

export interface LmInstanceInfo {
  modelKey: string
  contextTokens: number | null
  maxContextTokens: number | null
  parallel: number | null
  sizeBytes: number | null
}

export interface LmInstanceRead {
  ok: boolean
  message: string
  instances: LmInstanceInfo[]
}

export function parseLmsInstances(payload: unknown): LmInstanceInfo[] {
  if (!Array.isArray(payload)) return []
  const instances: LmInstanceInfo[] = []
  for (const entry of payload) {
    if (typeof entry !== 'object' || entry === null) continue
    const item = entry as Record<string, unknown>
    if (typeof item.modelKey !== 'string' || !isModelKey(item.modelKey)) continue
    instances.push({
      modelKey: item.modelKey,
      contextTokens: positiveInt(item.contextLength),
      maxContextTokens: positiveInt(item.maxContextLength),
      parallel: positiveInt(item.parallel),
      sizeBytes: positiveInt(item.sizeBytes),
    })
  }
  return instances
}

const GIB = 1024 ** 3
// The CLI prints grouped numbers and one verdict line, and it exits 0 even when it found no model, so
// the text is the only reliable answer.
const ESTIMATE_MEMORY = /Estimated Total Memory:\s*([\d.,]+)\s*GiB/i
const ESTIMATE_CONTEXT = /Context Length:\s*([\d.,]+)\b/i
const ESTIMATE_VERDICT = /Estimate:\s*(.+)/i

function parseGroupedNumber(raw: string): number | null {
  const value = Number(raw.replace(/,/g, ''))
  return Number.isFinite(value) && value > 0 ? value : null
}

export interface LmLoadEstimate {
  ok: boolean
  message: string
  estimatedBytes: number | null
  contextTokens: number | null
  verdict: string
}

export function parseLmsEstimate(text: string): LmLoadEstimate {
  const memory = ESTIMATE_MEMORY.exec(text)
  const context = ESTIMATE_CONTEXT.exec(text)
  const verdict = ESTIMATE_VERDICT.exec(text)
  if (!memory) return { ok: false, message: firstLine(text), estimatedBytes: null, contextTokens: null, verdict: '' }
  return {
    ok: true,
    message: '',
    estimatedBytes: Math.round((parseGroupedNumber(memory[1]) ?? 0) * GIB),
    contextTokens: context ? parseGroupedNumber(context[1]) : null,
    verdict: verdict ? verdict[1].trim() : '',
  }
}

export interface LmLoadResult {
  ok: boolean
  message: string
  contextTokens: number | null
  parallel: number | null
}

// The reload answer carries what the server ended up holding, read back from `lms ps` rather than
// repeated from what was asked for.
export function readBackInstance(instances: readonly LmInstanceInfo[], modelKey: string): LmLoadResult {
  const instance = instances.find((entry) => entry.modelKey === modelKey) ?? null
  if (!instance) {
    return { ok: false, message: 'LM Studio did not report the model back after the load.', contextTokens: null, parallel: null }
  }
  return { ok: true, message: '', contextTokens: instance.contextTokens, parallel: instance.parallel }
}

// A CLI failure is a wall of text with the reason at the top; a long path is never worth showing.
export function firstLine(text: string): string {
  const line = text
    .split(/\r?\n/)
    .map((entry) => entry.trim())
    .find((entry) => entry !== '')
  if (!line) return 'LM Studio did not answer.'
  return line.length > 200 ? `${line.slice(0, 200)}…` : line
}

function optionalPositiveInt(value: unknown): boolean {
  return value === null || (typeof value === 'number' && Number.isInteger(value) && value > 0)
}

export function isLmInstanceList(value: unknown): value is LmInstanceInfo[] {
  if (!Array.isArray(value)) return false
  return value.every((entry) => {
    if (typeof entry !== 'object' || entry === null) return false
    const input = entry as Record<string, unknown>
    if (!isModelKey(input.modelKey)) return false
    return (
      optionalPositiveInt(input.contextTokens) &&
      optionalPositiveInt(input.maxContextTokens) &&
      optionalPositiveInt(input.parallel) &&
      optionalPositiveInt(input.sizeBytes)
    )
  })
}

export function isLmInstanceRead(value: unknown): value is LmInstanceRead {
  if (typeof value !== 'object' || value === null) return false
  const input = value as Record<string, unknown>
  if (typeof input.ok !== 'boolean' || typeof input.message !== 'string') return false
  return isLmInstanceList(input.instances)
}

export function isLmLoadEstimate(value: unknown): value is LmLoadEstimate {
  if (typeof value !== 'object' || value === null) return false
  const input = value as Record<string, unknown>
  if (typeof input.ok !== 'boolean' || typeof input.message !== 'string' || typeof input.verdict !== 'string') {
    return false
  }
  return optionalPositiveInt(input.estimatedBytes) && optionalPositiveInt(input.contextTokens)
}

export function isLmLoadResult(value: unknown): value is LmLoadResult {
  if (typeof value !== 'object' || value === null) return false
  const input = value as Record<string, unknown>
  if (typeof input.ok !== 'boolean' || typeof input.message !== 'string') return false
  return optionalPositiveInt(input.contextTokens) && optionalPositiveInt(input.parallel)
}

