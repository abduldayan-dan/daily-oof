import { isOverdue, todayISO } from './dates'
import { isDying } from './rot'
import type { Task, View } from './types'

/**
 * Alive: neither finished nor buried.
 *
 * Buried tasks are gone from every list in the app — that is what burying
 * means — and they come back only through the graveyard. Filtering here rather
 * than in each view is what stops one of them reappearing in a count.
 */
export function isLive(task: Task): boolean {
  return !task.completed_at && !task.buried_at
}

/** In the graveyard: buried, and nobody else has taken it on. */
export function isBuried(task: Task): boolean {
  return Boolean(task.buried_at) && !task.handed_off_at
}

/** Somebody else's problem now. Listed in the project, not the graveyard. */
export function isHandedOff(task: Task): boolean {
  return Boolean(task.handed_off_at)
}

/**
 * Sort order, straight from the brief: overdue first, then by due date, then
 * undated by creation.
 *
 * Undated tasks sort newest-first so a task you just captured appears at the
 * top of its group rather than buried at the bottom of a long list.
 */
export function sortTasks(tasks: Task[]): Task[] {
  return [...tasks].sort((a, b) => {
    const aOverdue = isOverdue(a.due_date, a.completed_at)
    const bOverdue = isOverdue(b.due_date, b.completed_at)
    if (aOverdue !== bOverdue) return aOverdue ? -1 : 1

    // Dated before undated.
    if (a.due_date && !b.due_date) return -1
    if (!a.due_date && b.due_date) return 1

    if (a.due_date && b.due_date && a.due_date !== b.due_date) {
      return a.due_date < b.due_date ? -1 : 1
    }

    return b.created_at.localeCompare(a.created_at)
  })
}

/**
 * Manual order, set by dragging.
 *
 * Rows written before the position migration have no position; they sink below
 * everything ordered rather than jumping to the top, and pick up a real
 * position the first time anything is dropped near them.
 */
function byPosition(tasks: Task[]): Task[] {
  return [...tasks].sort((a, b) => {
    if (a.position == null && b.position == null) {
      return b.created_at.localeCompare(a.created_at)
    }
    if (a.position == null) return 1
    if (b.position == null) return -1
    return a.position - b.position
  })
}

/**
 * Where dragging is allowed. Today is driven by dates and Done is a record of
 * what already happened — hand-ordering either one would be meaningless, and
 * the drag would appear to fail when the view re-sorted underneath it.
 */
/**
 * Where a drag means something.
 *
 * Both of these keep a manual order, but in different columns: "all" writes
 * `position`, a project writes `project_position`. Two numbers rather than
 * one, so arranging a project does not quietly reorder "all" as well.
 */
export function isManualView(view: View): boolean {
  return view.kind === 'all' || view.kind === 'project'
}

/** Done view reads as history: most recently finished first. */
function sortCompleted(tasks: Task[]): Task[] {
  return [...tasks].sort((a, b) =>
    (b.completed_at ?? '').localeCompare(a.completed_at ?? ''),
  )
}

export function selectTasks(tasks: Task[], view: View): Task[] {
  const open = tasks.filter(isLive)

  switch (view.kind) {
    case 'all':
      return byPosition(open)

    // Today includes anything overdue. Hiding what you already missed is how a
    // task list quietly stops being trusted.
    case 'today': {
      const today = todayISO()
      return sortTasks(open.filter((t) => t.due_date && t.due_date <= today))
    }

    case 'done':
      return sortCompleted(
        tasks.filter((t) => t.completed_at && !t.buried_at),
      )

    case 'project':
      return byPosition(open.filter((t) => t.project_id === view.projectId))

    // These three draw themselves from the full task list rather than from a
    // filtered slice, so there is nothing for the list renderer to show.
    case 'graveyard':
    case 'sweep':
    case 'wrapped':
      return []
  }
}

/** Newest grave first. */
export function selectBuried(tasks: Task[]): Task[] {
  return tasks
    .filter(isBuried)
    .sort((a, b) => (b.buried_at ?? '').localeCompare(a.buried_at ?? ''))
}

/** Longest wait first — the one most likely to need chasing. */
export function selectHandedOff(tasks: Task[], projectId?: string): Task[] {
  return tasks
    .filter(isHandedOff)
    .filter((t) => (projectId ? t.project_id === projectId : true))
    .sort((a, b) => (a.handed_off_at ?? '').localeCompare(b.handed_off_at ?? ''))
}

/** Open task counts per project id, plus the top-level view counts. */
export function openCounts(tasks: Task[]) {
  const open = tasks.filter(isLive)
  const today = todayISO()

  const byProject = new Map<string, number>()
  for (const task of open) {
    if (!task.project_id) continue
    byProject.set(task.project_id, (byProject.get(task.project_id) ?? 0) + 1)
  }

  return {
    all: open.length,
    today: open.filter((t) => t.due_date && t.due_date <= today).length,
    byProject,
    graveyard: tasks.filter(isBuried).length,
    // What the sweep will ask about. Shown as a number, never as a notification.
    dying: open.filter((t) => isDying(t, today)).length,
  }
}
