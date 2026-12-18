import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

// Verbatim from `lms ps --json` and `lms load <key> -c 131072 --parallel 4 --estimate-only -y` on the
// machine this app runs on, so the parsers answer to the text the real CLI actually prints.
export const PS_JSON =
  '[{"type":"llm","modelKey":"qwen3.5-4b-3d-coder","format":"gguf","displayName":"Qwen3.5 4B 3D Coder",' +
  '"sizeBytes":3384372864,"identifier":"qwen3.5-4b-3d-coder","maxContextLength":262144,"contextLength":65536,' +
  '"status":"idle","queued":0,"parallel":4},{"type":"llm","modelKey":"meta-llama-3.1-8b-instruct",' +
  '"sizeBytes":4920739168,"maxContextLength":131072,"contextLength":8192,"status":"idle","queued":0,"parallel":4}]'

export const ESTIMATE_TEXT =
  'Model: qwen3.5-4b-3d-coder\n' +
  'Context Length: 131,072\n' +
  'Estimated GPU Memory:   7.81 GiB\n' +
  'Estimated Total Memory: 7.81 GiB\n' +
  '\n' +
  'Estimate: This model may be loaded based on your resource guardrails settings.\n'

export const NOT_FOUND_TEXT =
  'Model not found\n\nNo model found that matches model key "nothing-here".\n\nTo see a list of all downloaded models, run:\n\n    lms ls\n'

// The rows the fake keeps as memory, in the CLI's own field names, keyed the way the mock server names
// its models. A load rewrites the context and the concurrency in these rows, as the server does.
export const MOCK_ROWS = [
  {
    modelKey: 'mock-big',
    maxContextLength: 262_144,
    contextLength: 65_536,
    parallel: 4,
    sizeBytes: 3_384_372_864,
    status: 'loaded',
  },
  {
    modelKey: 'mock-small',
    maxContextLength: 8_192,
    contextLength: 8_192,
    parallel: 4,
    sizeBytes: 4_920_739_168,
    status: 'idle',
  },
]

export type FakeLmsMode = '' | 'fail' | 'notfound' | 'slow'

export interface FakeLms {
  // The value for BRANCHLOG_LMS_BIN: main runs a .js/.cjs override with its own node, so no spec ever
  // starts the real 120 MB binary.
  bin: string
  // Every argument vector the fake was handed, one JSON array per line.
  args(): string[][]
  // The context and concurrency the fake believes it loaded, read back from its own state.
  loaded(): { contextLength: number; parallel: number }[]
  setMode: (mode: FakeLmsMode) => void
  close(): void
}

export function startFakeLms(options: { rows?: unknown[]; estimateText?: string; mode?: FakeLmsMode } = {}): FakeLms {
  const dir = mkdtempSync(path.join(tmpdir(), 'branchlog-lms-'))
  const statePath = path.join(dir, 'state.json')
  const logPath = path.join(dir, 'argv.jsonl')
  const modePath = path.join(dir, 'mode')
  writeFileSync(statePath, JSON.stringify({ rows: options.rows ?? MOCK_ROWS, estimateText: options.estimateText ?? ESTIMATE_TEXT }), 'utf8')
  writeFileSync(logPath, '', 'utf8')
  writeFileSync(modePath, options.mode ?? '', 'utf8')
  const bin = path.join(dir, 'fake-lms.cjs')
  writeFileSync(
    bin,
    `const fs = require('node:fs')
const statePath = ${JSON.stringify(statePath)}
const logPath = ${JSON.stringify(logPath)}
const modePath = ${JSON.stringify(modePath)}
const argv = process.argv
const start = argv.findIndex((entry) => entry === 'ps' || entry === 'load')
const args = start < 0 ? [] : argv.slice(start)
fs.appendFileSync(logPath, JSON.stringify(args) + '\\n')
const mode = fs.readFileSync(modePath, 'utf8')
const state = JSON.parse(fs.readFileSync(statePath, 'utf8'))
if (args[0] === 'ps') {
  process.stdout.write(JSON.stringify(state.rows))
  process.exit(0)
}
if (mode === 'notfound') {
  process.stdout.write(${JSON.stringify(NOT_FOUND_TEXT)})
  process.exit(0)
}
if (mode === 'fail') {
  process.stderr.write('error: could not reach LM Studio\\n')
  process.exit(1)
}
if (mode === 'slow') {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1500)
}
if (args.includes('--estimate-only')) {
  process.stdout.write(state.estimateText)
  process.exit(0)
}
const context = Number(args[args.indexOf('-c') + 1])
const parallel = Number(args[args.indexOf('--parallel') + 1])
state.rows = state.rows.map((entry) => ({ ...entry, contextLength: context, parallel }))
fs.writeFileSync(statePath, JSON.stringify(state), 'utf8')
process.stdout.write('Loading model\\nDone. ' + args[1] + ' is loaded.\\n')
process.exit(0)
`,
    'utf8',
  )
  return {
    bin,
    args: () => {
      const body = readFileSync(logPath, 'utf8').trim()
      if (body === '') return []
      return body.split('\n').map((line) => JSON.parse(line) as string[])
    },
    loaded: () => {
      const state = JSON.parse(readFileSync(statePath, 'utf8')) as { rows: { contextLength: number; parallel: number }[] }
      return state.rows.map((row) => ({ contextLength: row.contextLength, parallel: row.parallel }))
    },
    setMode: (mode) => writeFileSync(modePath, mode, 'utf8'),
    close: () => rmSync(dir, { recursive: true, force: true }),
  }
}
