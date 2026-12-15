'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

import { normaliseColor } from '@/lib/colors'
import { sweep as copy, rot as rotCopy } from '@/lib/copy'
import { addDaysISO } from '@/lib/dates'
import { dyingTasks, roastFor, rotOf } from '@/lib/rot'
import type { Project, Task } from '@/lib/types'

type Tally = { kept: number; rescheduled: number; buried: number }

/**
 * The weekly sweep: one card, three verdicts, keyboard only.
 *
 * The queue is taken once, when the sweep opens, and then never recomputed.
 * Keeping a task resets its rot and drops it out of "dying" instantly — if the
 * queue were live, the card behind the one you just judged would shift under
 * your hand and the count would fall by two.
 *
 * The target is ten cards in under two minutes, which rules out a mouse: the
 * shortcuts are the interface and the buttons are the discoverable version of
 * them.
 */
export function Sweep({
  tasks,
  projects,
  todayIso,
  onKeep,
  onReschedule,
  onBury,
}: {
  tasks: Task[]
  projects: Project[]
  todayIso: string
  onKeep: (id: string) => void
  onReschedule: (id: string, date: string) => void
  onBury: (id: string) => void
}) {
  const [queue] = useState<Task[]>(() => dyingTasks(tasks, todayIso))
  const [index, setIndex] = useState(0)
  const [tally, setTally] = useState<Tally>({ kept: 0, rescheduled: 0, buried: 0 })
  const [picking, setPicking] = useState(false)
  const dateRef = useRef<HTMLInputElement>(null)

  const task = queue[index]

  const advance = useCallback(() => {
    setPicking(false)
    setIndex((i) => i + 1)
  }, [])

  const keep = useCallback(() => {
    if (!task) return
    onKeep(task.id)
    setTally((t) => ({ ...t, kept: t.kept + 1 }))
    advance()
  }, [task, onKeep, advance])

  const bury = useCallback(() => {
    if (!task) return
    onBury(task.id)
    setTally((t) => ({ ...t, buried: t.buried + 1 }))
    advance()
  }, [task, onBury, advance])

  const reschedule = useCallback(
    (date: string) => {
      if (!task || !date) return
      onReschedule(task.id, date)
      setTally((t) => ({ ...t, rescheduled: t.rescheduled + 1 }))
      advance()
    },
    [task, onReschedule, advance],
  )

  // Focus the picker when it opens, so "r" then a date needs no mouse.
  useEffect(() => {
    if (picking) dateRef.current?.focus()
  }, [picking])

  useEffect(() => {
    if (!task) return

    function onKeyDown(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey) return

      // While the picker is open the keys belong to it; Esc backs out.
      if (picking) {
        if (event.key === 'Escape') {
          event.preventDefault()
          setPicking(false)
        }
        return
      }

      const target = event.target as HTMLElement | null
      if (target && (target.isContentEditable || /^(input|textarea|select)$/i.test(target.tagName))) {
        return
      }

      const key = event.key.toLowerCase()
      if (key === 'k') {
        event.preventDefault()
        keep()
      } else if (key === 'b') {
        event.preventDefault()
        bury()
      } else if (key === 'r') {
        event.preventDefault()
        setPicking(true)
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [task, picking, keep, bury])

  if (queue.length === 0) {
    return (
      <div className="empty">
        <p className="empty-title">{copy.empty}</p>
        <p className="empty-hint">{copy.emptyHint}</p>
      </div>
    )
  }

  if (!task) {
    return (
      <div className="empty">
        <p className="empty-title">{copy.doneTitle}</p>
        <p className="empty-hint">{copy.tally(tally.kept, tally.rescheduled, tally.buried)}</p>
        <p className="empty-hint">{copy.doneHint}</p>
      </div>
    )
  }

  const project = projects.find((p) => p.id === task.project_id)
  const { days } = rotOf(task, todayIso)
  const roast = roastFor(task, 'dying', days)

  return (
    <div className="sweep">
      <p className="sweep-progress num">{copy.progress(index + 1, queue.length)}</p>

      {/* Keyed on the task so each card animates in rather than the text
          swapping inside one box. */}
      <div className="sweep-card" key={task.id}>
        <p className="sweep-title">{task.title}</p>

        <div className="task-meta">
          {project ? (
            <span className="task-meta-item">
              <span className="project-dot" data-color={normaliseColor(project.color)} />
              {project.name}
            </span>
          ) : null}
          <span className="task-meta-item num">{rotCopy.age(days)}</span>
        </div>

        {roast ? <p className="task-roast">{roast}</p> : null}

        {picking ? (
          <div className="sweep-picker">
            <input
              ref={dateRef}
              className="attr-control"
              type="date"
              aria-label="New due date"
              min={todayIso}
              defaultValue={addDaysISO(todayIso, 7)}
              onChange={(e) => reschedule(e.target.value)}
            />
            <span className="sweep-hint">{copy.rescheduleHint}</span>
          </div>
        ) : (
          <>
            <div className="sweep-actions">
              <button className="button" onClick={keep}>
                {copy.keep}
              </button>
              <button className="button" data-variant="outline" onClick={() => setPicking(true)}>
                {copy.reschedule}
              </button>
              <button className="button" data-variant="ghost" onClick={bury}>
                {copy.bury}
              </button>
            </div>
            <p className="sweep-hint">{copy.skipHint}</p>
          </>
        )}
      </div>
    </div>
  )
}
