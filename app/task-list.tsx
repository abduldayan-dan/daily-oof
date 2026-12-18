'use client'

import type { Project, Task } from '@/lib/types'

import { TaskRow, type SharedRow } from './task-row'
import { useDragOrder } from './use-drag-order'

/**
 * The list, plus the drag state that belongs to it.
 *
 * Split out of Workspace because the drag needs per-row element refs and a
 * pointer session of its own, none of which the rest of the workspace cares
 * about.
 */
export function TaskList({
  tasks,
  projects,
  todayIso,
  draggable,
  expandedId,
  completing,
  enteringId,
  deletingId,
  restoringId,
  onExpand,
  onToggle,
  onUpdate,
  onDelete,
  onReorder,
  shared,
}: {
  tasks: Task[]
  projects: Project[]
  todayIso: string
  draggable: boolean
  expandedId: string | null
  completing: Set<string>
  enteringId: string | null
  deletingId: string | null
  restoringId: string | null
  onExpand: (id: string) => void
  onToggle: (task: Task) => void
  onUpdate: (id: string, patch: Partial<Task>) => Promise<boolean>
  onDelete: (id: string) => void
  onReorder: (id: string, toIndex: number, siblings: Task[]) => void
  shared: SharedRow
}) {
  const ids = tasks.map((t) => t.id)
  const { state, register, onHandleDown, onHandleMove, finish } = useDragOrder(
    ids,
    (id, toIndex) => onReorder(id, toIndex, tasks),
  )

  const dragging = state.draggingId

  return (
    <ul className="task-list" data-dragging={dragging ? 'true' : undefined}>
      {tasks.map((task, index) => (
        <li key={task.id} className="task-slot">
          {/* The seam the row would drop into. Rendered above each row, plus
              once more after the last one.

              Both children are keyed on purpose. Without keys React matches
              them positionally, so the line appearing shifts the row to index
              1, the element type at index 0 changes, and the row is destroyed
              and rebuilt mid-drag — replaying its entry animation and dropping
              the element ref the drag is measuring against. */}
          {dragging && state.targetIndex === index ? (
            <span key="line" className="drop-line" aria-hidden="true" />
          ) : null}

          <TaskRow
            key="row"
            task={task}
            projects={projects}
            todayIso={todayIso}
            shared={shared}
            expanded={expandedId === task.id}
            completing={completing.has(task.id)}
            entering={enteringId === task.id}
            deleting={deletingId === task.id}
            restoring={restoringId === task.id}
            draggable={draggable}
            dragging={dragging === task.id}
            dragOffsetY={dragging === task.id ? state.offsetY : 0}
            registerRow={register}
            onHandleDown={onHandleDown}
            onHandleMove={onHandleMove}
            onHandleUp={finish}
            onExpand={() => onExpand(task.id)}
            onToggle={() => onToggle(task)}
            onUpdate={(patch) => onUpdate(task.id, patch)}
            onDelete={() => onDelete(task.id)}
          />
        </li>
      ))}

      {dragging && state.targetIndex === tasks.length ? (
        <li className="task-slot">
          <span className="drop-line" aria-hidden="true" />
        </li>
      ) : null}
    </ul>
  )
}
