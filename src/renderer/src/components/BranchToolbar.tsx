import { memo } from 'react'
import type { Task } from '@shared/types'
import { useTaskRowState } from '../lib/task-row-state'
import { useNotebook } from '../store/notebook'
import { TaskActions } from './TaskActions'

interface BranchToolbarProps {
  task: Task
}

// The card's controls, floated above it so its text owns the full width. It lives inside the
// node, so it follows the card through a drag, a resize, and the canvas pan and zoom.
export const BranchToolbar = memo(function BranchToolbar({ task }: BranchToolbarProps) {
  const { canLetGo } = useTaskRowState(task)
  const editing = useNotebook((state) => state.focusedId === task.id)

  return (
    <div
      className="branch-toolbar nopan nodrag"
      role="toolbar"
      aria-label="Branch actions"
      data-editing={editing ? 'true' : 'false'}
    >
      <TaskActions taskId={task.id} branch canLetGo={canLetGo} dropped={task.droppedAt !== null} />
    </div>
  )
})
