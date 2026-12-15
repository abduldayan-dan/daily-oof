/**
 * `due_date` is a Postgres `date` — a calendar day with no time and no zone.
 *
 * The trap: `new Date('2026-03-12')` parses as UTC midnight, so anyone west of
 * Greenwich renders it as the 11th. Everything here therefore works on
 * 'YYYY-MM-DD' strings, or builds a Date from explicit local parts.
 */

/** Today as 'YYYY-MM-DD' in the viewer's own timezone. */
export function todayISO(): string {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}

/** Parse 'YYYY-MM-DD' into a Date at local midnight. */
export function toLocalDate(iso: string): Date {
  const [year, month, day] = iso.split('-').map(Number)
  return new Date(year, month - 1, day)
}

/** Format a Date as 'YYYY-MM-DD' using its local parts, never its UTC ones. */
export function isoFromDate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

/**
 * Shift a 'YYYY-MM-DD' by whole days.
 *
 * Going through a local Date rather than adding 86,400,000 milliseconds is
 * what makes this survive daylight saving: on the two days a year that are 23
 * or 25 hours long, millisecond arithmetic lands on the wrong calendar day.
 */
export function addDaysISO(iso: string, days: number): string {
  const date = toLocalDate(iso)
  date.setDate(date.getDate() + days)
  return isoFromDate(date)
}

/** Day of the week for a 'YYYY-MM-DD', 0 = Sunday. */
export function weekdayOf(iso: string): number {
  return toLocalDate(iso).getDay()
}

export function isOverdue(dueDate: string | null, completedAt: string | null) {
  if (!dueDate || completedAt) return false
  return dueDate < todayISO()
}

export function isDueToday(dueDate: string | null) {
  return dueDate === todayISO()
}

/** Short, human due label: Today, Tomorrow, Yesterday, or '12 Mar'. */
export function formatDue(iso: string): string {
  const today = todayISO()
  if (iso === today) return 'Today'

  const target = toLocalDate(iso)
  const base = toLocalDate(today)
  const days = Math.round(
    (target.getTime() - base.getTime()) / (1000 * 60 * 60 * 24),
  )

  if (days === 1) return 'Tomorrow'
  if (days === -1) return 'Yesterday'

  const sameYear = target.getFullYear() === base.getFullYear()
  return target.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  })
}

/** 'Completed 12 Mar' style label for the Done view. */
export function formatCompleted(timestamp: string): string {
  return new Date(timestamp).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
  })
}

/**
 * Whole days from one 'YYYY-MM-DD' to another. Negative if `to` is earlier.
 *
 * Both ends are local midnight, so the span between them is 23 or 25 hours on
 * the two days a year that change. Rounding is what absorbs that; dividing and
 * truncating would report 6 days for a week that crossed a spring forward.
 */
export function daysBetweenISO(from: string, to: string): number {
  const start = toLocalDate(from)
  const end = toLocalDate(to)
  return Math.round((end.getTime() - start.getTime()) / 86_400_000)
}

/** The local calendar day a timestamp fell on, as 'YYYY-MM-DD'. */
export function isoFromTimestamp(timestamp: string): string {
  return isoFromDate(new Date(timestamp))
}

/**
 * The Monday on or before a 'YYYY-MM-DD'.
 *
 * Weeks start on Monday here regardless of locale: the done record is grouped
 * by working week, and a Sunday-start grid splits a Saturday's work away from
 * the five days it belongs to.
 */
export function weekStartISO(iso: string): string {
  const day = weekdayOf(iso)
  const backToMonday = day === 0 ? 6 : day - 1
  return addDaysISO(iso, -backToMonday)
}
