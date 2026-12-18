import { create } from 'zustand'
import type { IdeaEntry } from '@shared/types'
import { projectRefForText } from './briefs'
import { undoEditing } from './history'
import { useNotebook } from './notebook'

interface IdeasState {
  open: boolean
  // A card cannot land on a day that is not today, so the drag says so while it is still in the air.
  blocked: boolean
  query: string
  entries: IdeaEntry[]
  error: string | null
  // The card this panel deleted, while its undo is still on the table. The toast itself belongs to the
  // day's history, so the strip names it only when the backlog was the one that asked.
  pendingUndo: string | null
  show: () => void
  hide: () => void
  toggle: () => void
  setBlocked: (blocked: boolean) => void
  setQuery: (query: string) => void
  refresh: () => Promise<void>
  rename: (id: string, text: string) => void
  remove: (id: string) => void
  undoRemove: () => void
}

// Reads are not queued: the newest one wins, so a refresh that lands after the person deleted a card
// cannot put the dead card back on screen.
let readSeq = 0

export const useIdeas = create<IdeasState>((set, get) => ({
  open: false,
  blocked: false,
  query: '',
  entries: [],
  error: null,
  pendingUndo: null,

  show: () => {
    set({ open: true, blocked: false })
    void get().refresh()
  },

  hide: () => set({ open: false, blocked: false, pendingUndo: null }),

  toggle: () => (get().open ? get().hide() : get().show()),

  setBlocked: (blocked) => {
    if (get().blocked === blocked) return
    set({ blocked })
  },

  setQuery: (query) => set({ query }),

  refresh: async () => {
    const seq = ++readSeq
    try {
      const entries = await window.branchlog.tasks.ideas()
      if (seq === readSeq) set({ entries, error: null })
    } catch (error) {
      console.error(error)
      if (seq === readSeq) set({ error: 'The idea backlog could not be read.' })
    }
  },

  // One idea is one row, so an edit here is an edit on its own day. The day's own store takes the
  // write when that day is open, which keeps the row, its debounce and its undo in one place.
  rename: (id, text) => {
    set((state) => ({
      entries: state.entries.map((entry) => (entry.id === id ? { ...entry, text } : entry)),
    }))
    if (useNotebook.getState().tasks.some((task) => task.id === id)) {
      useNotebook.getState().updateText(id, text)
      return
    }
    void (async () => {
      try {
        await window.branchlog.tasks.update({ id, text, projectId: projectRefForText(text) })
      } catch (error) {
        console.error(error)
        set({ error: 'Could not save that idea.' })
      }
    })()
  },

  // The card is gone from the notebook, and with it the row on its own day. The copies other days
  // already carry stay, and simply lose the link.
  remove: (id) => {
    useNotebook.getState().deleteTask(id)
    set({ pendingUndo: id })
    void get().refresh()
  },

  undoRemove: () => {
    set({ pendingUndo: null })
    undoEditing()
    void get().refresh()
  },
}))

export function filterIdeas(entries: IdeaEntry[], query: string): IdeaEntry[] {
  const needle = query.trim().toLowerCase()
  if (needle === '') return entries
  return entries.filter(
    (entry) =>
      entry.text.toLowerCase().includes(needle) || entry.contextNote.toLowerCase().includes(needle),
  )
}
