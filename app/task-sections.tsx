'use client'

import { useMemo } from 'react'

import type { Project, Task } from '@/lib/types'

import { TaskList } from './task-list'
import type { SharedRow } from './task-row'

const NO_PROJECT = '__none__'

/**
 * The all view, grouped under project headings.
 *
 * From section 6 of the brand spec, which goes beyond styling: the list is
 * divided by project, each section carrying its own count and rule. Today and
 * Done stay flat — one is driven by dates, the other is a record.
 *
 * Dragging reorders within a section. Moving a task between projects is done
 * in the row's editor, not by dragging across a heading.
 */
export function TaskSections({
  tasks,
  projects,
  ...row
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
  const groups = useMemo(() => {
    const byProject = new Map<string, Task[]>()
    for (const task of tasks) {
      const key = task.project_id ?? NO_PROJECT
      const list = byProject.get(key)
      if (list) list.push(task)
      else byProject.set(key, [task])
    }

    // Projects in sidebar order, then anything unassigned. Empty sections are
    // left out: a heading with nothing under it is just noise.
    const ordered = projects
      .filter((p) => byProject.has(p.id))
      .map((p) => ({ key: p.id, name: p.name, tasks: byProject.get(p.id)! }))

    const loose = byProject.get(NO_PROJECT)
    if (loose) ordered.push({ key: NO_PROJECT, name: 'no project', tasks: loose })

    return ordered
  }, [tasks, projects])

  return (
    <div className="task-sections">
      {groups.map((group) => (
        <section key={group.key}>
          <div className="section-heading">
            <h2 className="section-title">{group.name}</h2>
            <span className="section-count">
              <span className="num">{group.tasks.length}</span> open
            </span>
          </div>
          <TaskList tasks={group.tasks} projects={projects} {...row} />
        </section>
      ))}
    </div>
  )
}
