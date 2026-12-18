import type { Task } from '@shared/types'
import { finishedLaterLabel } from './state-label'
import { useNotebook } from '../store/notebook'

// One owner for how a row reads: the derived chain state and everything painted or
// gated from it. The task line asks here, and so does the branch card's toolbar.
export function useTaskRowState(task: Task) {
  const chainState = useNotebook((state) => state.chainStates[task.id])
  const derivedState = chainState?.state ?? (task.done ? 'done' : task.droppedAt ? 'dropped' : 'open')
  const finishedLater = derivedState === 'finished-later'
  const carriedFromDay = chainState?.carriedFromDay ?? null
  const carriedDays = chainState?.carriedDays ?? 0
  return {
    chainState,
    derivedState,
    finishedLater,
    isIdea: task.status === 'idea',
    shownDone: task.done || finishedLater,
    carriedFromDay,
    carriedDays,
    isCarriedCopy: derivedState === 'open' && carriedFromDay !== null && carriedDays > 0,
    droppedOn: derivedState === 'dropped' ? (chainState?.date ?? task.droppedAt) : null,
    canLetGo: derivedState === 'open' && !task.done,
    finishedLabel: chainState?.date
      ? `${finishedLaterLabel(chainState.date)}. Activate to open.`
      : 'Finished later. Activate to open.',
  }
}
