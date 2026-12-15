'use client'

import { useEffect, useMemo, useState } from 'react'

import { fun } from '@/lib/copy'
import { createClient } from '@/lib/supabase/client'
import type { Project, Task, TaskEvent } from '@/lib/types'
import { buildWrapped, lastMonth } from '@/lib/wrapped'

const copy = fun.wrapped

/**
 * Oof Wrapped.
 *
 * One card, sized and composed to be screenshotted, for the month that just
 * ended. Names are hidden by default and that default is not negotiable: these
 * are client names, and the whole reason anyone screenshots this is to show
 * somebody outside the project. Revealing is one click; a leak is not
 * one click back.
 */
export function Wrapped({
  tasks,
  projects,
  todayIso,
}: {
  tasks: Task[]
  projects: Project[]
  todayIso: string
}) {
  const [events, setEvents] = useState<TaskEvent[] | null>(null)
  const [reveal, setReveal] = useState(false)

  const period = useMemo(() => lastMonth(todayIso), [todayIso])

  /**
   * Burials and resurrections only exist in task_events, and the workspace
   * never loads that table — it would be dead weight on every page view for a
   * card most people open once a month.
   */
  useEffect(() => {
    let cancelled = false
    const supabase = createClient()

    void supabase
      .from('task_events')
      .select('*')
      .gte('created_at', `${period.start}T00:00:00`)
      .lte('created_at', `${period.end}T23:59:59.999`)
      .then(({ data }) => {
        if (!cancelled) setEvents((data as TaskEvent[]) ?? [])
      })

    return () => {
      cancelled = true
    }
  }, [period.start, period.end])

  const data = useMemo(
    () => buildWrapped(tasks, projects, events ?? [], period),
    [tasks, projects, events, period],
  )

  // Hold the card until the events land, so the burial count does not climb
  // from zero in front of whoever is already pointing a camera at it.
  if (events === null) {
    return (
      <div className="empty">
        <p className="empty-hint">counting…</p>
      </div>
    )
  }

  if (data.quiet) {
    return (
      <div className="empty">
        <p className="empty-title">{copy.empty(period.label)}</p>
        <p className="empty-hint">{copy.emptyHint}</p>
      </div>
    )
  }

  /** Names are the only thing the toggle touches; numbers are always safe. */
  const name = (value: string) => (reveal ? value : copy.hidden)

  return (
    <div className="wrapped">
      <div className="wrapped-card">
        <p className="wrapped-kicker">{copy.kicker}</p>
        <h2 className="wrapped-title">{copy.title(period.label)}</h2>

        <div className="wrapped-numbers">
          <Figure value={data.killed} label={copy.killed} />
          <Figure value={data.buried} label={copy.buried} />
          <Figure value={data.resurrected} label={copy.resurrected} />
        </div>

        <dl className="wrapped-notes">
          <Note
            label={copy.longestRotting}
            value={
              data.longestRotting
                ? copy.longestRottingValue(name(data.longestRotting.title), data.longestRotting.days)
                : copy.none
            }
          />
          <Note
            label={copy.mostDodged}
            value={data.mostDodged ? name(data.mostDodged.name) : copy.none}
          />
          <Note
            label={copy.longestWait}
            value={
              data.longestWait
                ? copy.longestWaitValue(name(data.longestWait.name), data.longestWait.days)
                : copy.none
            }
          />
        </dl>
      </div>

      <div className="wrapped-controls">
        <button className="text-button" onClick={() => setReveal((r) => !r)}>
          {reveal ? copy.hide : copy.reveal}
        </button>
        <span className="wrapped-hint" data-revealed={reveal || undefined}>
          {reveal ? copy.revealedHint : copy.shareHint}
        </span>
      </div>
    </div>
  )
}

function Figure({ value, label }: { value: number; label: string }) {
  return (
    <div className="wrapped-figure">
      <span className="wrapped-value num">{value}</span>
      <span className="wrapped-label">{label}</span>
    </div>
  )
}

function Note({ label, value }: { label: string; value: string }) {
  return (
    <div className="wrapped-note">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  )
}
