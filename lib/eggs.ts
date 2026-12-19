/**
 * Shared logic for the easter eggs and reactions.
 *
 * Kept pure and in one place so twenty small surprises do not become twenty
 * scattered conditionals. Anything touching localStorage is guarded — these run
 * during SSR too, where `window` does not exist.
 */
import { capture, reactions } from './copy'
import type { Task } from './types'

export const MILESTONE_EVERY = 25
export const QUICK_MS = 60_000 // "that was quick"
export const STREAK_WINDOW_MS = 30_000 // five captures inside this earns a streak
export const STREAK_TARGET = 5
export const COMBO_WINDOW_MS = 60_000 // completions inside this chain together
export const COMBO_TARGET = 3
export const AVALANCHE_AT = 10 // overdue count where the tone changes
export const STALE_DAYS = 30 // "this one's been here a while"
export const IDLE_MS = 5 * 60_000

const DAY = 86_400_000

/* --- storage -------------------------------------------------------------- */

const KEY = {
  theme: 'daily-oof:theme',
  focus: 'daily-oof:focus',
  lastOpen: 'daily-oof:last-open',
  anniversary: 'daily-oof:anniversary-seen',
  rotSeen: 'daily-oof:rot-explained',
  muted: 'daily-oof:muted',
  theRest: 'daily-oof:the-rest-open',
  sharedOofs: 'daily-oof:shared-oofs-open',
} as const

function read(key: string): string | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage.getItem(key)
  } catch {
    // Safari in private mode throws rather than returning null.
    return null
  }
}

function write(key: string, value: string) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(key, value)
  } catch {
    /* not worth breaking anything over */
  }
}

/* --- theme ---------------------------------------------------------------- */

/**
 * The brand spec ships both themes, so this is a real preference rather than
 * the unlockable it used to be. 'system' follows prefers-color-scheme.
 */
export type Theme = 'system' | 'light' | 'dark'

export function storedTheme(): Theme {
  const value = read(KEY.theme)
  return value === 'light' || value === 'dark' ? value : 'system'
}

export function storeTheme(theme: Theme) {
  write(KEY.theme, theme)
}

/**
 * The kill sound. Off is the quiet default for anyone who opens this in an
 * office; the toggle sits next to the theme switch.
 */
export function storedMuted(): boolean {
  return read(KEY.muted) !== '0'
}

export function storeMuted(muted: boolean) {
  write(KEY.muted, muted ? '1' : '0')
}

/**
 * The collapsed sidebar section. Open is the default on a first visit: the
 * graveyard and the sweep are no use to someone who never finds them, and the
 * cost of being wrong is one click. Once it has been closed, that sticks.
 */
export function storedTheRestOpen(): boolean {
  return read(KEY.theRest) !== '0'
}

export function storeTheRestOpen(open: boolean) {
  write(KEY.theRest, open ? '1' : '0')
}

/**
 * The shared-oofs section. Open by default, and for the opposite reason to
 * "the rest": this is where other people's expectations of you live, and a
 * section that hides those by default would be doing you a disservice.
 */
export function storedSharedOpen(): boolean {
  return read(KEY.sharedOofs) !== '0'
}

export function storeSharedOpen(open: boolean) {
  write(KEY.sharedOofs, open ? '1' : '0')
}

/** Focus mode: sidebar away, list centred. What konami now unlocks. */
export function storedFocus(): boolean {
  return read(KEY.focus) === '1'
}

export function storeFocus(on: boolean) {
  write(KEY.focus, on ? '1' : '0')
}

/* --- once-per-day / once-ever gates --------------------------------------- */

function todayKey() {
  const d = new Date()
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`
}

/** True the first time this is called on a given calendar day. */
export function claimFirstOpenOfDay(): boolean {
  const today = todayKey()
  if (read(KEY.lastOpen) === today) return false
  write(KEY.lastOpen, today)
  return true
}

/**
 * True once, ever: the first time anything in the list has gone stale.
 *
 * Claims its slot as it fires, so a refresh does not show it again. There is
 * no way to see it a second time, which is the point — it explains a mechanic
 * once and then trusts you to have understood.
 */
export function claimRotExplainer(): boolean {
  if (read(KEY.rotSeen)) return false
  write(KEY.rotSeen, '1')
  return true
}

/** True once, on or after the first anniversary of the oldest task. */
export function claimAnniversary(tasks: Task[]): number | null {
  if (tasks.length === 0) return null
  if (read(KEY.anniversary)) return null

  const oldest = tasks.reduce((acc, t) =>
    t.created_at < acc.created_at ? t : acc,
  )
  const years = Math.floor(
    (Date.now() - new Date(oldest.created_at).getTime()) / (365 * DAY),
  )
  if (years < 1) return null

  write(KEY.anniversary, String(years))
  return years
}

/* --- task queries --------------------------------------------------------- */

export function ageInDays(iso: string): number {
  return Math.floor((Date.now() - new Date(iso).getTime()) / DAY)
}

/** An identical open task already exists. Completed ones do not count. */
export function findDuplicate(tasks: Task[], title: string): Task | undefined {
  const needle = title.trim().toLowerCase()
  if (!needle) return undefined
  return tasks.find(
    (t) => !t.completed_at && t.title.trim().toLowerCase() === needle,
  )
}

export function completedCount(tasks: Task[]): number {
  return tasks.filter((t) => t.completed_at).length
}

export function overdueCount(tasks: Task[], todayIso: string): number {
  return tasks.filter(
    (t) => !t.completed_at && t.due_date && t.due_date < todayIso,
  ).length
}

/** The longest-standing open task, used for "that one took a while". */
export function oldestOpenId(tasks: Task[]): string | null {
  const open = tasks.filter((t) => !t.completed_at)
  if (open.length === 0) return null
  return open.reduce((acc, t) => (t.created_at < acc.created_at ? t : acc)).id
}

/* --- copy ----------------------------------------------------------------- */

/**
 * Placeholder escalation when Enter is pressed on an empty field. Re-exported
 * from the copy file rather than duplicated — these two lists drifted apart
 * once already.
 */
export const EMPTY_NAGS: readonly string[] = capture.emptyNags

/**
 * Past a certain amount of overdue, encouragement stops working. Naming it is
 * kinder than pretending it is fine.
 */
export function avalancheLine(count: number): string {
  if (count >= 25) return reactions.avalancheWorst
  if (count >= AVALANCHE_AT) return reactions.avalanche(count)
  return ''
}

/** Age at which finishing something long-overdue earns the whole screen. */
export const BIG_REMARK_DAYS = 14

/**
 * `big` decides between a full-page moment and an inline line. Clearing a
 * three-day-old task should not stop the world; clearing something you have
 * been avoiding for a month should.
 */
export function completionRemark(
  task: Task,
  oldestId: string | null,
): { text: string; big: boolean } | null {
  const age = ageInDays(task.created_at)

  if (Date.now() - new Date(task.created_at).getTime() < QUICK_MS) {
    return { text: reactions.quick, big: false }
  }
  if (task.id === oldestId && age >= 2) {
    return { text: reactions.tookDays(age), big: age >= BIG_REMARK_DAYS }
  }
  return null
}
