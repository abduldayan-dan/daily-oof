export type Project = {
  id: string
  user_id: string
  name: string
  color: string
  archived: boolean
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
