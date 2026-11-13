import { create } from 'zustand'
import type { MapLayoutMode } from '@shared/types'
import { useNotebook } from './notebook'

interface PreferenceState {
  autoSeparate: boolean
  swipeToPan: boolean
  autoCarry: boolean
  highlightCarried: boolean
  mapExpandChains: boolean
  mapLayout: MapLayoutMode
  loaded: boolean
  load: () => void
  setAutoSeparate: (on: boolean) => void
  setSwipeToPan: (on: boolean) => void
  setAutoCarry: (on: boolean) => void
  setHighlightCarried: (on: boolean) => void
  setMapExpandChains: (on: boolean) => void
  setMapLayout: (mode: MapLayoutMode) => void
}

export const usePreferences = create<PreferenceState>((set, get) => ({
  autoSeparate: true,
  swipeToPan: true,
  autoCarry: true,
  highlightCarried: true,
  mapExpandChains: false,
  mapLayout: 'mind',
  loaded: false,

  load: () => {
    try {
      set({
        autoSeparate: window.branchlog.settings.autoSeparate(),
        swipeToPan: window.branchlog.settings.swipeToPan(),
        autoCarry: window.branchlog.settings.autoCarry(),
        highlightCarried: window.branchlog.settings.highlightCarried(),
        mapExpandChains: window.branchlog.settings.mapExpandChains(),
        mapLayout: window.branchlog.settings.mapLayout(),
        loaded: true,
      })
    } catch (error) {
      console.error(error)
      set({ autoSeparate: true, swipeToPan: true, autoCarry: true, highlightCarried: true, mapExpandChains: false, mapLayout: 'mind', loaded: true })
    }
  },

  setAutoSeparate: (on) => {
    const previous = get().autoSeparate
    set({ autoSeparate: on })
    const wrote = window.branchlog.settings.setAutoSeparate(on)
    if (wrote.ok) return
    set({ autoSeparate: previous })
    useNotebook.setState({ error: 'Could not save that setting.' })
  },

  setSwipeToPan: (on) => {
    const previous = get().swipeToPan
    set({ swipeToPan: on })
    const wrote = window.branchlog.settings.setSwipeToPan(on)
    if (wrote.ok) return
    set({ swipeToPan: previous })
    useNotebook.setState({ error: 'Could not save that setting.' })
  },

  setAutoCarry: (on) => {
    const previous = get().autoCarry
    set({ autoCarry: on })
    const wrote = window.branchlog.settings.setAutoCarry(on)
    if (wrote.ok) return
    set({ autoCarry: previous })
    useNotebook.setState({ error: 'Could not save that setting.' })
  },

  setHighlightCarried: (on) => {
    const previous = get().highlightCarried
    set({ highlightCarried: on })
    const wrote = window.branchlog.settings.setHighlightCarried(on)
    if (wrote.ok) return
    set({ highlightCarried: previous })
    useNotebook.setState({ error: 'Could not save that setting.' })
  },

  setMapExpandChains: (on) => {
    const previous = get().mapExpandChains
    set({ mapExpandChains: on })
    const wrote = window.branchlog.settings.setMapExpandChains(on)
    if (wrote.ok) return
    set({ mapExpandChains: previous })
    useNotebook.setState({ error: 'Could not save that setting.' })
  },

  setMapLayout: (mode) => {
    const previous = get().mapLayout
    set({ mapLayout: mode })
    const wrote = window.branchlog.settings.setMapLayout(mode)
    if (wrote.ok) return
    set({ mapLayout: previous })
    useNotebook.setState({ error: 'Could not save that setting.' })
  },
}))

export function autoSeparateEnabled(): boolean {
  return usePreferences.getState().autoSeparate
}
