import { create } from 'zustand'
import { defaultAiSettings, type AiSettings } from '@shared/ai-settings'
import type { LmHostInfo, LmInstanceInfo } from '@shared/lm-host'
import type { AiConnectionResult } from '@shared/types'

interface AiSettingsState {
  open: boolean
  settings: AiSettings
  testing: boolean
  connection: AiConnectionResult | null
  host: LmHostInfo | null
  hostLoading: boolean
  instances: LmInstanceInfo[]
  instancesMessage: string
  instancesLoading: boolean
  error: string
  show: () => void
  hide: () => void
  load: () => void
  update: (patch: Partial<AiSettings>) => void
  testConnection: () => Promise<void>
  refreshHost: (force?: boolean) => Promise<void>
  refreshInstances: () => Promise<void>
}

let pendingForceRead = false

export const useAiSettings = create<AiSettingsState>((set, get) => ({
  open: false,
  settings: defaultAiSettings(),
  testing: false,
  connection: null,
  host: null,
  hostLoading: false,
  instances: [],
  instancesMessage: '',
  instancesLoading: false,
  error: '',

  show: () => {
    set({ open: true, settings: window.branchlog.ai.settings(), connection: null, error: '' })
    void get().refreshHost()
    void get().refreshInstances()
  },

  hide: () => set({ open: false }),

  load: () => set({ settings: window.branchlog.ai.settings() }),

  update: (patch) => {
    const next = { ...get().settings, ...patch }
    const wrote = window.branchlog.ai.setSettings(next)
    if (!wrote.ok) {
      set({ error: wrote.message })
      return
    }
    set({ settings: next, error: '' })
    // The host's numbers describe the address they were read from, so a new address voids them.
    if (patch.baseUrl !== undefined) void get().refreshHost(true)
  },

  refreshHost: async (force = false) => {
    // A forced read must not be lost because one was already running: the running one answers the
    // address before the change, so it has to be followed by another.
    if (get().hostLoading) {
      if (force) pendingForceRead = true
      return
    }
    set({ hostLoading: true })
    try {
      const host = await window.branchlog.ai.hostInfo({ baseUrl: get().settings.baseUrl, force })
      set({ host, hostLoading: false })
    } catch (error) {
      console.error(error)
      set({
        hostLoading: false,
        host: { ok: false, message: 'Could not read LM Studio.', models: [], totalMemoryBytes: 0, freeMemoryBytes: 0 },
      })
    }
    if (pendingForceRead) {
      pendingForceRead = false
      void get().refreshHost(true)
    }
  },

  // Concurrency is not in the REST answer; only the command line knows it, so this read costs a process.
  refreshInstances: async () => {
    if (get().instancesLoading) return
    set({ instancesLoading: true })
    try {
      const read = await window.branchlog.ai.instances()
      set({ instances: read.instances, instancesMessage: read.message, instancesLoading: false })
    } catch (error) {
      console.error(error)
      set({ instances: [], instancesMessage: 'Could not read the loaded models.', instancesLoading: false })
    }
  },

  testConnection: async () => {
    if (get().testing) return
    set({ testing: true, connection: null })
    try {
      const result = await window.branchlog.ai.testConnection(get().settings.baseUrl)
      set({ testing: false, connection: result })
      if (result.ok && !get().settings.enabled) get().update({ enabled: true })
    } catch (error) {
      console.error(error)
      const message = error instanceof Error ? error.message : 'Could not complete that request'
      set({ testing: false, connection: { ok: false, message } })
    }
  },
}))

export function toggleAiSettings(): void {
  const state = useAiSettings.getState()
  if (state.open) state.hide()
  else state.show()
}