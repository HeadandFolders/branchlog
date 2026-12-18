import { format } from 'date-fns'
import { localDateKey, parseDateKey } from '@shared/dates'
import type { TaskStatus } from '@shared/task-status'

export function shortDate(dateKey: string): string {
  const date = parseDateKey(dateKey)
  const pattern = date.getFullYear() === parseDateKey(localDateKey()).getFullYear() ? 'MMM d' : 'MMM d, yyyy'
  return format(date, pattern)
}

export function carriedLabel(fromDay: string, days: number): string {
  return `Carried from ${shortDate(fromDay)} · day ${days}`
}

export function finishedLaterLabel(day: string): string {
  return `Finished ${shortDate(day)}`
}

export function droppedLabel(day: string): string {
  return `Let go on ${shortDate(day)}`
}

// Names the click rather than the state, because one click moves the box to the next of three.
export function statusLabel(status: TaskStatus): string {
  if (status === 'checked') return 'Park this as an idea'
  if (status === 'idea') return 'Take this off the idea state'
  return 'Mark task done'
}
