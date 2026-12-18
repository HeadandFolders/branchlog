import { freemem, totalmem } from 'node:os'
import { now } from '@shared/clock'
import type { AiSettings } from '@shared/ai-settings'
import { effectiveContextTokens, pickLmModel, type LmHostInfo, type LmModelInfo } from '@shared/lm-host'
import { listServerModels } from './lm-studio'

const CACHE_MS = 15_000

export interface HostModelsRead {
  models: LmModelInfo[]
  message: string
}

let cache: { at: number; baseUrl: string; models: LmModelInfo[] } | null = null
let inflight: { baseUrl: string; promise: Promise<HostModelsRead> } | null = null

function cachedModels(baseUrl: string, force: boolean): LmModelInfo[] | null {
  if (!cache || cache.baseUrl !== baseUrl) return null
  if (!force && now().getTime() - cache.at < CACHE_MS) return cache.models
  return null
}

// One read in flight per address, so a comment and an ask landing together do not both pay for it.
export async function readHostModels(baseUrl: string, force = false): Promise<HostModelsRead> {
  const hit = cachedModels(baseUrl, force)
  if (hit) return { models: hit, message: '' }
  if (inflight && inflight.baseUrl === baseUrl) return inflight.promise
  const promise = (async (): Promise<HostModelsRead> => {
    try {
      const result = await listServerModels(baseUrl)
      if (result.ok) {
        cache = { at: now().getTime(), baseUrl, models: result.models }
        return { models: result.models, message: '' }
      }
      const stale = cache && cache.baseUrl === baseUrl ? cache.models : []
      return { models: stale, message: result.message }
    } finally {
      if (inflight && inflight.baseUrl === baseUrl) inflight = null
    }
  })()
  inflight = { baseUrl, promise }
  return promise
}

export async function hostInfo(baseUrl: string, force = false): Promise<LmHostInfo> {
  const read = await readHostModels(baseUrl, force)
  return {
    ok: read.message === '',
    message: read.message,
    models: read.models,
    totalMemoryBytes: totalmem(),
    freeMemoryBytes: freemem(),
  }
}

export async function detectedContext(settings: AiSettings): Promise<number | null> {
  const read = await readHostModels(settings.baseUrl)
  return pickLmModel(read.models, settings.model)?.loadedContextTokens ?? null
}

// The one owner of the number every prompt budget is measured against. Before this, the app only ever
// knew what a person typed into a field.
export async function contextTokensFor(settings: AiSettings): Promise<number> {
  return effectiveContextTokens({
    mode: settings.contextMode,
    setting: settings.modelContextTokens,
    detected: await detectedContext(settings),
  })
}
