import { create } from 'zustand'
import type { LmLoadEstimate, LmLoadRequest, LmLoadResult } from '@shared/lm-host'
import { useAiSettings } from './ai-settings'

interface LmLoadState {
  estimate: LmLoadEstimate | null
  estimating: boolean
  applying: boolean
  applied: string
  requestEstimate: (input: LmLoadRequest) => Promise<void>
  clearEstimate: () => void
  apply: (input: LmLoadRequest) => Promise<void>
}

// A reload takes tens of seconds and changes facts the panel did not choose, so everything here is one
// command and what came back from it. Nothing is stored between windows.
export const useLmLoad = create<LmLoadState>((set, get) => ({
  estimate: null,
  estimating: false,
  applying: false,
  applied: '',

  requestEstimate: async (input) => {
    if (get().estimating || get().applying) return
    set({ estimating: true, estimate: null })
    try {
      const estimate = await window.branchlog.ai.estimateLoad(input)
      set({ estimating: false, estimate })
    } catch (error) {
      console.error(error)
      const message = error instanceof Error ? error.message : 'Could not estimate that load.'
      set({
        estimating: false,
        estimate: { ok: false, message, estimatedBytes: null, contextTokens: null, verdict: '' },
      })
    }
  },

  clearEstimate: () => {
    // An estimate describes the numbers it was asked about. Once those change it describes nothing,
    // and a stale GiB next to a new context length is worse than no GiB at all.
    if (get().estimate === null && get().applied === '') return
    set({ estimate: null, applied: '' })
  },

  apply: async (input) => {
    if (get().applying) return
    set({ applying: true, applied: '' })
    let result: LmLoadResult
    try {
      result = await window.branchlog.ai.applyLoad(input)
    } catch (error) {
      console.error(error)
      const message = error instanceof Error ? error.message : 'Could not reload the model.'
      set({ applying: false, applied: message, estimate: null })
      return
    }
    set({
      applying: false,
      applied: result.ok
        ? `Loaded with ${result.contextTokens?.toLocaleString('en-US') ?? 'an unknown context'}.`
        : result.message,
      // The estimate described the load that has now happened; it is not a forecast any more.
      estimate: null,
    })
    if (result.ok) {
      // Both host reads are forced: what they said before describes the load that just ended.
      void useAiSettings.getState().refreshHost(true)
      void useAiSettings.getState().refreshInstances()
    }
  },
}))
