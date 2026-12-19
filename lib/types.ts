export type Project = {
  id: string
  user_id: string
  name: string
  color: string
  archived: boolean
  /**
   * A shared oof rather than a project of your own.
   *
   * Set when the list is made, not inferred from who is on it: a list you have
   * made and not yet invited anybody to is still a shared oof, and nothing
   * should change category because of what somebody else did.
   */
  is_shared: boolean
  created_at: string
  /** One editable line saying where this project actually stands. */
  status_line: string | null
  status_updated_at: string | null
}

export type Task = {
  id: string
  user_id: string
  project_id: string | null
  title: string
  notes: string | null
  due_date: string | null
  /**
   * A flag, not a level. Set only by a bare "!" in capture; there is no picker.
   * The old high/medium/low text survives in the database as priority_legacy —
   * see supabase/003-priority-boolean.sql.
   */
  priority: boolean | null
  completed_at: string | null
  created_at: string
  updated_at: string
  /**
   * What rot is measured from. Set on create, edit, reschedule, keep and
   * resurrect — deliberately not on complete or bury, and deliberately not
   * updated_at, which a trigger bumps on every write.
   */
  last_touched_at: string | null
  /** Set means buried: out of every list, in the graveyard, recoverable. */
  buried_at: string | null
  handed_off_to: string | null
  handed_off_note: string | null
  handed_off_at: string | null
  /**
   * Manual order, set by dragging. Null means the row predates the position
   * migration; those sink to the bottom rather than jumping to the top.
   */
  position: number | null
  /** Manual order within this task's project. Null until one is dragged. */
  project_position: number | null
  /**
   * Who wrote it, as opposed to whose it is. On a shared list these differ:
   * permission to edit, bury or delete-forever reads this, not user_id.
   * Backfilled from user_id, so it is never null on an existing row.
   */
  created_by: string | null
  /**
   * Who is meant to do it. Null means nobody in particular, which on a shared
   * list means it stays in the list and reaches no personal view.
   */
  assignee_id: string | null
}

/**
 * A personal sidebar folder, e.g. "Interiors Source".
 *
 * Deliberately per user rather than per project: everyone files the same
 * shared list wherever it suits them, and Dan's grouping is invisible to
 * Areej.
 */
export type ProjectGroup = {
  id: string
  user_id: string
  name: string
  position: number | null
  created_at: string
}

/**
 * Who is on a list.
 *
 * user_id is null until the invite is claimed, because an invite is addressed
 * to an email that may not have signed in yet.
 */
export type ProjectMember = {
  id: string
  project_id: string
  user_id: string | null
  invited_email: string
  role: 'owner' | 'member'
  status: 'pending' | 'active'
  /** This member's own folder for this list. Theirs, not the owner's. */
  group_id: string | null
  last_seen_at: string | null
  /** When the invitation was shown. Null means it has not been. */
  welcomed_at: string | null
  created_at: string
}

export type TaskNote = {
  id: string
  task_id: string
  author_id: string
  body: string
  created_at: string
}

/** What happened, as opposed to what is currently true. Feeds Oof Wrapped. */
export type TaskEventType =
  | 'created'
  | 'completed'
  | 'buried'
  | 'resurrected'
  | 'handed_off'
  | 'kept'
  | 'rescheduled'

export type TaskEvent = {
  id: string
  task_id: string | null
  user_id: string
  /** Who did it, as opposed to whose recap it belongs in. */
  actor_id: string | null
  type: TaskEventType
  created_at: string
}

/** Every place the main pane can be. */
export type View =
  | { kind: 'all' }
  | { kind: 'today' }
  | { kind: 'done' }
  | { kind: 'project'; projectId: string }
  | { kind: 'graveyard' }
  | { kind: 'sweep' }
  | { kind: 'wrapped' }
