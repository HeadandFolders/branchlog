export type TaskStatus = 'unchecked' | 'checked' | 'idea'

export const TASK_STATUSES = ['unchecked', 'checked', 'idea'] as const

// The checkbox walks the whole circle: an unchecked box records the work, recording it
// parks it as an idea, and an idea that is picked up again goes back to an empty box.
const NEXT_STATUS: Record<TaskStatus, TaskStatus> = {
  unchecked: 'checked',
  checked: 'idea',
  idea: 'unchecked',
}

export function nextTaskStatus(status: TaskStatus): TaskStatus {
  return NEXT_STATUS[status]
}

// Only 'checked' is work completed. 'idea' is deliberately not done: it must not light the
// calendar and must not carry forward.
export function isCheckedStatus(status: TaskStatus): boolean {
  return status === 'checked'
}

export function statusFromDone(done: boolean): TaskStatus {
  return done ? 'checked' : 'unchecked'
}

export function isTaskStatus(value: unknown): value is TaskStatus {
  return typeof value === 'string' && (TASK_STATUSES as readonly string[]).includes(value)
}
