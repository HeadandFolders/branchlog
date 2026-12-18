import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { MODEL_CONTEXT_TOKENS_RANGE } from '@shared/ai-settings'
import {
  PARALLEL_RANGE,
  firstLine,
  isModelKey,
  parseLmsEstimate,
  parseLmsInstances,
  readBackInstance,
  type LmInstanceRead,
  type LmLoadEstimate,
  type LmLoadResult,
  type LmLoadRequest,
} from '@shared/lm-host'
import { readHostModels } from './ai-context-window'

const PS_TIMEOUT_MS = 15_000
const ESTIMATE_TIMEOUT_MS = 30_000
const LOAD_TIMEOUT_MS = 180_000
const MAX_OUTPUT_BYTES = 512 * 1024
const MAX_OUTPUT_CHARS = 40_000

export interface LoadRequest extends LmLoadRequest {
  baseUrl: string
}

interface RunResult {
  ok: boolean
  message: string
  stdout: string
  text: string
}

// The CLI is the only thing that can change what LM Studio holds, and it lives beside the model files.
// A test may name a script instead, which runs under the same node the spec already runs on.
function lmsCommand(): { file: string; prefix: string[] } {
  const override = process.env.BRANCHLOG_LMS_BIN
  if (override && /\.(?:c|m)?js$/i.test(override)) return { file: process.execPath, prefix: [override] }
  if (override) return { file: override, prefix: [] }
  const name = process.platform === 'win32' ? 'lms.exe' : 'lms'
  return { file: path.join(os.homedir(), '.lmstudio', 'bin', name), prefix: [] }
}

// No shell, so nothing in a model key is ever parsed as a command: the key arrives as one argument and
// the only other arguments are numbers that were checked before this ran.
function runLms(args: readonly string[], timeoutMs: number): Promise<RunResult> {
  const { file, prefix } = lmsCommand()
  if (!existsSync(file)) {
    return Promise.resolve({
      ok: false,
      message: `The lms command was not found at ${file}.`,
      stdout: '',
      text: '',
    })
  }
  return new Promise((resolve) => {
    execFile(
      file,
      [...prefix, ...args],
      { windowsHide: true, timeout: timeoutMs, maxBuffer: MAX_OUTPUT_BYTES, encoding: 'utf8' },
      (error, stdout, stderr) => {
        const out = typeof stdout === 'string' ? stdout : ''
        const err = typeof stderr === 'string' ? stderr : ''
        const text = `${out}\n${err}`.slice(0, MAX_OUTPUT_CHARS)
        if (!error) {
          resolve({ ok: true, message: '', stdout: out.slice(0, MAX_OUTPUT_CHARS), text })
          return
        }
        const timedOut = (error as NodeJS.ErrnoException & { signal?: string }).signal !== undefined
        const message = timedOut
          ? 'LM Studio took too long to answer.'
          : error.code === 'ENOENT'
            ? `The lms command could not run: ${error.message}`
            : firstLine(text) || `lms ${args[0] ?? ''} failed.`
        resolve({ ok: false, message, stdout: out.slice(0, MAX_OUTPUT_CHARS), text })
      },
    )
  })
}

export async function readInstances(): Promise<LmInstanceRead> {
  const run = await runLms(['ps', '--json'], PS_TIMEOUT_MS)
  if (!run.ok) return { ok: false, message: run.message, instances: [] }
  let parsed: unknown = null
  try {
    parsed = JSON.parse(run.stdout) as unknown
  } catch {
    return { ok: false, message: 'The loaded model list did not parse.', instances: [] }
  }
  return { ok: true, message: '', instances: parseLmsInstances(parsed) }
}

type Guard = { ok: true; args: string[] } | { ok: false; message: string }

function inRange(value: number, range: { min: number; max: number }): boolean {
  return Number.isInteger(value) && value >= range.min && value <= range.max
}

function formatCount(value: number): string {
  return value.toLocaleString('en-US')
}

// The key must be one the server itself reported, and the context must fit under the model's own
// ceiling. A number over that ceiling is not headroom: it is a load LM Studio will refuse or truncate.
async function guardLoad(input: LoadRequest): Promise<Guard> {
  if (!isModelKey(input.modelKey)) return { ok: false, message: 'Unknown model.' }
  if (!inRange(input.contextTokens, MODEL_CONTEXT_TOKENS_RANGE)) {
    return {
      ok: false,
      message: `Context length must be between ${formatCount(MODEL_CONTEXT_TOKENS_RANGE.min)} and ${formatCount(MODEL_CONTEXT_TOKENS_RANGE.max)} tokens.`,
    }
  }
  if (!inRange(input.parallel, PARALLEL_RANGE)) {
    return {
      ok: false,
      message: `Concurrent predictions must be between ${PARALLEL_RANGE.min} and ${PARALLEL_RANGE.max}.`,
    }
  }
  const read = await readHostModels(input.baseUrl)
  const model = read.models.find((entry) => entry.id === input.modelKey) ?? null
  if (!model) return { ok: false, message: 'LM Studio does not report that model.' }
  if (model.maxContextTokens !== null && input.contextTokens > model.maxContextTokens) {
    return { ok: false, message: `That model holds at most ${formatCount(model.maxContextTokens)} tokens.` }
  }
  return {
    ok: true,
    args: ['load', input.modelKey, '-c', String(input.contextTokens), '--parallel', String(input.parallel)],
  }
}

const NO_ESTIMATE: LmLoadEstimate = {
  ok: false,
  message: '',
  estimatedBytes: null,
  contextTokens: null,
  verdict: '',
}

export async function estimateLoad(input: LoadRequest): Promise<LmLoadEstimate> {
  const guard = await guardLoad(input)
  if (!guard.ok) return { ...NO_ESTIMATE, message: guard.message }
  const run = await runLms([...guard.args, '--estimate-only', '-y'], ESTIMATE_TIMEOUT_MS)
  const estimate = parseLmsEstimate(run.text)
  if (!estimate.ok && estimate.message === '') {
    return { ...estimate, message: run.message || 'LM Studio gave no estimate.' }
  }
  return estimate
}

let applyInflight: Promise<LmLoadResult> | null = null

const NO_LOAD: LmLoadResult = { ok: false, message: '', contextTokens: null, parallel: null }

// One reload at a time: a second Apply while a model is still loading would fight the first one, and
// the answer the panel gets has to describe the load the person actually asked for.
export function applyLoad(input: LoadRequest): Promise<LmLoadResult> {
  if (applyInflight) {
    return Promise.resolve({ ...NO_LOAD, message: 'A load is already running. Wait for it to finish.' })
  }
  const promise = (async (): Promise<LmLoadResult> => {
    const guard = await guardLoad(input)
    if (!guard.ok) return { ...NO_LOAD, message: guard.message }
    const run = await runLms([...guard.args, '-y'], LOAD_TIMEOUT_MS)
    if (!run.ok) return { ...NO_LOAD, message: run.message || 'LM Studio refused the load.' }
    const read = await readInstances()
    if (!read.ok) return { ...NO_LOAD, message: read.message }
    return readBackInstance(read.instances, input.modelKey)
  })()
  applyInflight = promise
  void promise.finally(() => {
    if (applyInflight === promise) applyInflight = null
  })
  return promise
}
