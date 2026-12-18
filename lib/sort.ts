import { isOverdue, todayISO } from './dates'
import { isDying } from './rot'
import type { Task, View } from './types'

/**
 * Who is looking, and which projects are shared with anybody.
 *
 * This exists because RLS stopped being a filter the moment lists could be
 * shared. Every task in every list you are on now comes back from the
 * database, which is correct — you are allowed to see them — but "allowed to
 * see" and "belongs in your today" are different questions, and only the
 * second one is this file's business.
 *
 * It is a required argument rather than an optional one on purpose: a call
 * site that forgot it would quietly fill one person's views with another
 * person's work, and that is not a failure anybody would notice in testing.
 */
export type Scope = {
  userId: string
  /** Projects with somebody other than you on them. */
  sharedProjectIds: ReadonlySet<string>
  /** Projects you are the owner of. */
  ownedProjectIds: ReadonlySet<string>
}

/**
 * Does this task belong in your own all/today/done?
 *
 * From the brief: an assigned task shows in the assignee's own views, and
 * "unassigned tasks only show in the shared list". So assignment is the act
 * that puts something on a person's plate — including a task you wrote
 * yourself in a shared list, which stays in the list until somebody's name is
 * on it. `@me` is how you put it on your own.
 */
export function reachesPersonalViews(task: Task, scope: Scope): boolean {
  if (task.assignee_id === scope.userId) return true
  // Assigned to somebody else. Theirs to carry, visible in the list.
  if (task.assignee_id != null) return false
  if (task.project_id && scope.sharedProjectIds.has(task.project_id)) return false
  return task.user_id === scope.userId
}

/**
 * Whose graveyard a buried task turns up in.
 *
 * The list's owner sees everything buried in it, and whoever wrote a task can
 * always find and resurrect it — otherwise burying your own work in a shared
 * list would be the one irreversible act in an app built around undoing
 * things.
 */
function reachesGraveyard(task: Task, scope: Scope): boolean {
  if (!isBuried(task)) return false
  if (task.created_by === scope.userId || task.user_id === scope.userId) return true
  return Boolean(task.project_id && scope.ownedProjectIds.has(task.project_id))
}

/**
 * What the sweep asks you about: dying tasks assigned to you, plus unassigned
 * dying tasks in lists you own. A member is never asked to pass judgement on
 * work nobody has handed them.
 */
export function reachesSweep(task: Task, scope: Scope, today: string): boolean {
  if (!isLive(task) || !isDying(task, today)) return false
  if (task.assignee_id === scope.userId) return true
  if (task.assignee_id != null) return false
  if (task.project_id && scope.sharedProjectIds.has(task.project_id)) {
    return scope.ownedProjectIds.has(task.project_id)
  }
  return task.user_id === scope.userId
}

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

export function selectTasks(tasks: Task[], view: View, scope: Scope): Task[] {
  const open = tasks.filter(isLive)
  // Your own three views are yours. A project page is the shared list itself,
  // so it is the one place that shows everybody's work.
  const mine = open.filter((t) => reachesPersonalViews(t, scope))

  switch (view.kind) {
    case 'all':
      return byPosition(mine)

    // Today includes anything overdue. Hiding what you already missed is how a
    // task list quietly stops being trusted.
    case 'today': {
      const today = todayISO()
      return sortTasks(mine.filter((t) => t.due_date && t.due_date <= today))
    }

    case 'done':
      return sortCompleted(
        tasks.filter(
          (t) =>
            t.completed_at && !t.buried_at && reachesPersonalViews(t, scope),
        ),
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
export function selectBuried(tasks: Task[], scope: Scope): Task[] {
  return tasks
    .filter((t) => reachesGraveyard(t, scope))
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
export function openCounts(tasks: Task[], scope: Scope) {
  const open = tasks.filter(isLive)
  const today = todayISO()
  // Counts have to agree with the lists they sit beside, so they run through
  // exactly the same rule rather than a second one that looks similar.
  const mine = open.filter((t) => reachesPersonalViews(t, scope))

  // A project's own count is the whole list, not your slice of it: it is the
  // number you would see on the page when you open it.
  const byProject = new Map<string, number>()
  for (const task of open) {
    if (!task.project_id) continue
    byProject.set(task.project_id, (byProject.get(task.project_id) ?? 0) + 1)
  }

  return {
    all: mine.length,
    today: mine.filter((t) => t.due_date && t.due_date <= today).length,
    byProject,
    graveyard: tasks.filter((t) => reachesGraveyard(t, scope)).length,
    // What the sweep will ask about. Shown as a number, never as a notification.
    dying: open.filter((t) => reachesSweep(t, scope, today)).length,
  }
}
