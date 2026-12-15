/**
 * The rot meter.
 *
 * Rot is how long a task has been left alone, in whole calendar days in the
 * viewer's own timezone. Not hours: a task captured at 11pm should not be a
 * day old at 1am. Everything here works from 'YYYY-MM-DD' strings for that
 * reason — see lib/dates.ts for why timestamps are the wrong unit for a day.
 */
import { daysBetweenISO, isoFromTimestamp } from './dates'
import { roasts } from './copy'
import type { Task } from './types'

/**
 * The thresholds, in one place, in days. Tune these and the whole meter moves:
 * row treatment, the sweep's queue and the sidebar's count all read from here.
 */
export const ROT_DAYS = {
  stale: 3,
  rotting: 7,
  dying: 14,
} as const

export type RotStage = 'fresh' | 'stale' | 'rotting' | 'dying'

/** Worst first. The cockpit and the sweep both want this order. */
export const ROT_ORDER: RotStage[] = ['dying', 'rotting', 'stale', 'fresh']

/**
 * Days of neglect.
 *
 * A future due date holds the clock: a task due in three weeks is not being
 * neglected, it is waiting. The clock then *starts* at the due date rather
 * than catching up to the last touch, so the day something falls due it reads
 * "0d" and begins ageing from there. The alternative — gating the display but
 * still counting from the last touch — makes a task jump from fresh to "30d"
 * overnight for no reason the reader can see.
 *
 * Done and buried tasks do not rot. They are finished and dead respectively,
 * and neither is a thing you can neglect.
 */
export function rotDays(task: Task, todayIso: string): number {
  if (task.completed_at || task.buried_at) return 0

  // Rows written before the foundations migration have no last_touched_at;
  // their creation date is the honest answer.
  const touched = isoFromTimestamp(task.last_touched_at ?? task.created_at)
  const from = task.due_date && task.due_date > touched ? task.due_date : touched

  if (from >= todayIso) return 0
  return daysBetweenISO(from, todayIso)
}

export function stageForDays(days: number): RotStage {
  if (days >= ROT_DAYS.dying) return 'dying'
  if (days >= ROT_DAYS.rotting) return 'rotting'
  if (days >= ROT_DAYS.stale) return 'stale'
  return 'fresh'
}

export type Rot = { days: number; stage: RotStage }

export function rotOf(task: Task, todayIso: string): Rot {
  const days = rotDays(task, todayIso)
  return { days, stage: stageForDays(days) }
}

/** What the weekly sweep asks for a verdict on. */
export function isDying(task: Task, todayIso: string): boolean {
  return !task.completed_at && !task.buried_at && rotDays(task, todayIso) >= ROT_DAYS.dying
}

export function dyingTasks(tasks: Task[], todayIso: string): Task[] {
  return tasks
    .filter((task) => isDying(task, todayIso))
    .sort((a, b) => rotDays(b, todayIso) - rotDays(a, todayIso))
}

/* --- roasts --------------------------------------------------------------- */

/** djb2. Not a hash anyone should rely on — it only has to spread ids. */
function hash(value: string): number {
  let h = 5381
  for (let i = 0; i < value.length; i += 1) {
    h = ((h << 5) + h + value.charCodeAt(i)) | 0
  }
  return Math.abs(h)
}

/**
 * A line for this task, at this stage.
 *
 * Picked by hashing the task's id rather than by Math.random. The bank is
 * still effectively random across tasks, but a given task keeps its line
 * instead of cycling through four jokes on every render — and the row re-renders
 * on every keystroke in capture. It changes when the task changes stage, which
 * is exactly when a new line is worth reading.
 */
export function roastFor(task: Task, stage: RotStage, days: number): string | null {
  if (stage === 'fresh') return null
  const bank = roasts[stage]
  const line = bank[hash(task.id + stage) % bank.length]
  return line.replace('{days}', String(days)).replace('{title}', task.title)
}
