/**
 * Oof Wrapped: a month, counted.
 *
 * Always the previous calendar month, which is what "available from the 1st"
 * means in practice — on the 1st of January, December is finished and can
 * finally be totalled.
 *
 * Counts come from two places on purpose. Kills are counted from
 * `tasks.completed_at`, because a task toggled done, undone and done again
 * would write two 'completed' events and inflate the number. Burials and
 * resurrections are counted from `task_events`, because the same task can be
 * buried, brought back and buried again, and the columns only remember the
 * last of those.
 */
import { daysBetweenISO, isoFromTimestamp } from './dates'
import type { Project, Task, TaskEvent } from './types'

export type Period = {
  /** First day of the month, 'YYYY-MM-DD'. */
  start: string
  /** Last day of the month, 'YYYY-MM-DD'. */
  end: string
  /** "December" or "December 2025" once the year has turned over. */
  label: string
}

/** The month before the one `todayIso` falls in. */
export function lastMonth(todayIso: string): Period {
  const [year, month] = todayIso.split('-').map(Number)
  const first = new Date(year, month - 2, 1) // month is 1-based; -2 steps back one
  const last = new Date(year, month - 1, 0) // day 0 of this month = last of previous

  const pad = (n: number) => String(n).padStart(2, '0')
  const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

  const sameYear = first.getFullYear() === year
  const label = first.toLocaleDateString(undefined, {
    month: 'long',
    ...(sameYear ? {} : { year: 'numeric' }),
  })

  return { start: iso(first), end: iso(last), label }
}

function within(timestamp: string | null, period: Period): boolean {
  if (!timestamp) return false
  const day = isoFromTimestamp(timestamp)
  return day >= period.start && day <= period.end
}

/**
 * Rot as of a given day, measured the same way the meter does: from the last
 * touch, or from the due date when that is later.
 */
function rotAt(task: Task, endIso: string): number {
  const touched = isoFromTimestamp(task.last_touched_at ?? task.created_at)
  const from = task.due_date && task.due_date > touched ? task.due_date : touched
  if (from >= endIso) return 0
  return daysBetweenISO(from, endIso)
}

export type Wrapped = {
  period: Period
  killed: number
  buried: number
  resurrected: number
  longestRotting: { title: string; days: number } | null
  mostDodged: { name: string; count: number } | null
  longestWait: { name: string; days: number } | null
  /** Nothing happened at all, so the card has nothing to say. */
  quiet: boolean
}

export function buildWrapped(
  tasks: Task[],
  projects: Project[],
  events: TaskEvent[],
  period: Period,
): Wrapped {
  const killed = tasks.filter((t) => within(t.completed_at, period)).length
  const buried = events.filter((e) => e.type === 'buried' && within(e.created_at, period)).length
  const resurrected = events.filter(
    (e) => e.type === 'resurrected' && within(e.created_at, period),
  ).length

  /**
   * The worst rot the month saw.
   *
   * A task that ended during the month is measured at the day it ended; one
   * still open at month end is measured at month end. Both numbers come
   * straight from stored columns, with one caveat worth knowing: a task
   * touched *after* the month closed reports the rot it has now rather than
   * the rot it had then, because nothing records what last_touched_at used to
   * be. It under-reports; it never invents.
   */
  let longestRotting: Wrapped['longestRotting'] = null
  for (const task of tasks) {
    if (isoFromTimestamp(task.created_at) > period.end) continue

    const ended = task.completed_at ?? task.buried_at
    const measureAt = ended
      ? within(ended, period)
        ? isoFromTimestamp(ended)
        : isoFromTimestamp(ended) > period.end
          ? period.end // ended later, so it was still open all month
          : null // ended before the month began
      : period.end

    if (!measureAt) continue
    const days = rotAt(task, measureAt)
    if (days > 0 && (!longestRotting || days > longestRotting.days)) {
      longestRotting = { title: task.title, days }
    }
  }

  /**
   * The project you avoided. Counted as tasks in it that were rotting or worse
   * at month end — a project with nine fresh tasks is busy, not dodged.
   */
  const dodged = new Map<string, number>()
  for (const task of tasks) {
    if (!task.project_id || task.completed_at || task.buried_at) continue
    if (isoFromTimestamp(task.created_at) > period.end) continue
    if (rotAt(task, period.end) < 7) continue
    dodged.set(task.project_id, (dodged.get(task.project_id) ?? 0) + 1)
  }

  let mostDodged: Wrapped['mostDodged'] = null
  for (const [projectId, count] of dodged) {
    if (mostDodged && count <= mostDodged.count) continue
    const name = projects.find((p) => p.id === projectId)?.name
    if (name) mostDodged = { name, count }
  }

  /** Still out there, longest first. Measured to month end, not to today. */
  let longestWait: Wrapped['longestWait'] = null
  for (const task of tasks) {
    if (!task.handed_off_at || !task.handed_off_to) continue
    const handedOn = isoFromTimestamp(task.handed_off_at)
    if (handedOn > period.end) continue
    const days = Math.max(0, daysBetweenISO(handedOn, period.end))
    if (!longestWait || days > longestWait.days) {
      longestWait = { name: task.handed_off_to, days }
    }
  }

  return {
    period,
    killed,
    buried,
    resurrected,
    longestRotting,
    mostDodged,
    longestWait,
    quiet: killed === 0 && buried === 0 && resurrected === 0,
  }
}
