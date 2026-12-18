import type { DragEvent as ReactDragEvent } from 'react'
import { localDateKey } from '@shared/dates'
import { useIdeas } from '../store/ideas'
import { useNotebook } from '../store/notebook'
import { useView } from '../store/view'

export const IDEA_DRAG_TYPE = 'application/x-branchlog-idea'

// Only today takes a drop: a card is work not started yet, and today is the one day the person can
// still start it on.
function takesDrops(): boolean {
  return useView.getState().view === 'daily' && useNotebook.getState().currentDate === localDateKey()
}

// The main list is one column, so the row the pointer sits over decides where the copy lands.
// Nothing over a row means the end of the list.
function rowUnder(clientY: number): string | null {
  let after: string | null = null
  for (const element of Array.from(document.querySelectorAll<HTMLElement>('[data-task-row]'))) {
    const box = element.getBoundingClientRect()
    const id = element.dataset.taskRow
    if (!id) continue
    if (box.top <= clientY && clientY <= box.bottom) return id
    if (box.bottom <= clientY) after = id
  }
  return after
}

export function installIdeaDrop(): () => void {
  const onDragOver = (event: DragEvent): void => {
    if (!event.dataTransfer?.types.includes(IDEA_DRAG_TYPE)) return
    const allowed = takesDrops()
    event.preventDefault()
    event.dataTransfer.dropEffect = allowed ? 'copy' : 'none'
    useIdeas.getState().setBlocked(!allowed)
  }
  const onDrop = (event: DragEvent): void => {
    if (!event.dataTransfer?.types.includes(IDEA_DRAG_TYPE)) return
    event.preventDefault()
    event.stopPropagation()
    useIdeas.getState().setBlocked(false)
    if (!takesDrops()) return
    const id = event.dataTransfer.getData(IDEA_DRAG_TYPE)
    const idea = useIdeas.getState().entries.find((entry) => entry.id === id)
    if (!idea) return
    if (useNotebook.getState().copyIdea(idea.id, idea.text, rowUnder(event.clientY)) === null) return
    useIdeas.getState().hide()
  }
  const onDragEnd = (): void => {
    useIdeas.getState().setBlocked(false)
  }
  document.addEventListener('dragover', onDragOver)
  document.addEventListener('drop', onDrop)
  document.addEventListener('dragend', onDragEnd)
  return () => {
    document.removeEventListener('dragover', onDragOver)
    document.removeEventListener('drop', onDrop)
    document.removeEventListener('dragend', onDragEnd)
  }
}

export function startIdeaDrag(event: ReactDragEvent<HTMLElement>, id: string): void {
  event.dataTransfer.setData(IDEA_DRAG_TYPE, id)
  event.dataTransfer.effectAllowed = 'copy'
}
