import { create } from 'zustand'

interface StatusMenuState {
  // The menu belongs to one row's checkbox, and opens where that checkbox is on the screen.
  taskId: string | null
  x: number
  y: number
  open: (taskId: string, x: number, y: number) => void
  close: () => void
}

export const useStatusMenu = create<StatusMenuState>((set) => ({
  taskId: null,
  x: 0,
  y: 0,
  open: (taskId, x, y) => set({ taskId, x, y }),
  close: () => set({ taskId: null }),
}))

export function openStatusMenu(target: HTMLElement, taskId: string): void {
  const box = target.getBoundingClientRect()
  useStatusMenu.getState().open(taskId, box.left, box.bottom + 4)
}

export function statusMenuIsOpen(): boolean {
  return useStatusMenu.getState().taskId !== null
}
