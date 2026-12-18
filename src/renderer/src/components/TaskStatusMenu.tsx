import { useEffect, useRef } from 'react'
import { Apple, Check, Circle } from 'lucide-react'
import { TASK_STATUSES, type TaskStatus } from '@shared/task-status'
import { useNotebook } from '../store/notebook'
import { useStatusMenu } from '../store/status-menu'

const STATUS_LABEL: Record<TaskStatus, string> = {
  unchecked: 'Not done',
  checked: 'Done',
  idea: 'Idea',
}

const STATUS_ICON: Record<TaskStatus, typeof Check> = {
  unchecked: Circle,
  checked: Check,
  idea: Apple,
}

// The three states are a cycle on a click, so a person who wants one state in particular
// right-clicks and picks it instead of walking around the circle.
export function TaskStatusMenu() {
  const rootRef = useRef<HTMLDivElement>(null)
  const taskId = useStatusMenu((state) => state.taskId)
  const x = useStatusMenu((state) => state.x)
  const y = useStatusMenu((state) => state.y)
  const close = useStatusMenu((state) => state.close)
  const current = useNotebook((state) => state.tasks.find((task) => task.id === taskId)?.status ?? null)

  useEffect(() => {
    if (taskId === null) return
    const onPointerDown = (event: PointerEvent): void => {
      if (rootRef.current?.contains(event.target as Node)) return
      close()
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') close()
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [taskId, close])

  if (taskId === null) return null
  return (
    <div
      ref={rootRef}
      role="menu"
      aria-label="Task state"
      className="task-status-menu nowheel nopan nodrag"
      style={{ left: x, top: y }}
    >
      {TASK_STATUSES.map((status) => {
        const Icon = STATUS_ICON[status]
        return (
          <button
            key={status}
            type="button"
            role="menuitemradio"
            aria-checked={status === current}
            data-status={status}
            className="task-status-choice"
            onClick={() => {
              void useNotebook.getState().setStatus(taskId, status)
              close()
            }}
          >
            <Icon size={12} strokeWidth={2.5} />
            <span>{STATUS_LABEL[status]}</span>
          </button>
        )
      })}
    </div>
  )
}
