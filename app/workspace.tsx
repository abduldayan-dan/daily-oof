'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { createClient } from '@/lib/supabase/client'
import { nextColor } from '@/lib/colors'
import {
  cockpit as cockpitCopy,
  errors,
  fun,
  graveyard as graveyardCopy,
  nav,
  reactions,
  shared as sharedCopy,
  rot as rotCopy,
  sweep as sweepCopy,
  views as viewsCopy,
} from '@/lib/copy'
import { addDaysISO, isoFromTimestamp } from '@/lib/dates'
import {
  COMBO_TARGET,
  COMBO_WINDOW_MS,
  IDLE_MS,
  MILESTONE_EVERY,
  avalancheLine,
  claimAnniversary,
  claimFirstOpenOfDay,
  claimRotExplainer,
  completedCount,
  completionRemark,
  oldestOpenId,
  overdueCount,
  storeFocus,
  storeMuted,
  storeTheme,
  storedFocus,
  storedMuted,
  storedTheme,
  type Theme,
} from '@/lib/eggs'
import { rotOf } from '@/lib/rot'
import {
  isManualView,
  openCounts,
  reachesPersonalViews,
  reachesSweep,
  selectBuried,
  selectTasks,
  type Scope,
} from '@/lib/sort'
import { playKill } from '@/lib/sound'
import type {
  Project,
  ProjectMember,
  Task,
  TaskEventType,
  TaskNote,
  View,
} from '@/lib/types'

import { Capture, type Draft, type Nudge } from './capture'
import { Invitation } from './invitation'
import { Confetti } from './confetti'
import { DoneSearch } from './done-search'
import { DoneSummary } from './done-summary'
import { Graveyard } from './graveyard'
import { ProjectCockpit } from './project-cockpit'
import { InviteIcon, PeopleIcon, SharePanel } from './share-panel'
import { Sidebar } from './sidebar'
import { Sweep } from './sweep'
import { TaskList } from './task-list'
import { TaskSections } from './task-sections'
import { Takeover, type TakeoverContent } from './takeover'
import { useIdle, useKonami } from './use-eggs'
import { useToday } from './use-today'
import { Wrapped } from './wrapped'

/** Keep these in step with --complete-ms and the delete animation in globals.css. */
const COMPLETE_MS = 320
const DELETE_MS = 220
const RESTORE_MS = 260
const NUDGE_MS = 2600
/** A nudge you can act on holds longer — 2.6s is not an undo window. */
const NUDGE_ACTION_MS = 7000

type EmptyCopy = { title: string; hint: string }

/**
 * The empty and just-cleared states, from the copy file.
 *
 * The graveyard, the sweep and wrapped render their own screens including
 * their own empty states, so they never reach these.
 */
const EMPTY_STATES: Record<View['kind'], EmptyCopy> = {
  ...viewsCopy.empty,
  graveyard: { title: '', hint: '' },
  sweep: { title: '', hint: '' },
  wrapped: { title: '', hint: '' },
}

const CLEARED_STATES: Partial<Record<View['kind'], EmptyCopy>> = viewsCopy.cleared

/** Gap between neighbours when seeding or appending. */
const POSITION_STEP = 1000

/**
 * Fields whose change counts as touching a task, and so resets its rot.
 *
 * Completing or burying one is not touching it, and neither is anything the
 * app writes on your behalf — a rot clock that resets itself is not measuring
 * anything.
 */
const TOUCHING_FIELDS = ['title', 'notes', 'due_date', 'project_id'] as const

/**
 * Midpoint between two neighbours, so a drop rewrites one row instead of
 * renumbering everything below it.
 */
function positionBetween(prev: number | null, next: number | null): number {
  if (prev == null && next == null) return POSITION_STEP
  if (prev == null) return next! - POSITION_STEP
  if (next == null) return prev + POSITION_STEP
  return (prev + next) / 2
}

function viewKey(view: View) {
  return view.kind === 'project' ? `project:${view.projectId}` : view.kind
}

export function Workspace({
  initialTasks,
  initialProjects,
  initialMembers,
  initialNotes,
  initialToday,
  email,
  userId,
  allowedDomains,
}: {
  initialTasks: Task[]
  initialProjects: Project[]
  initialMembers: ProjectMember[]
  initialNotes: TaskNote[]
  /** The server's idea of today, so rot renders identically on both sides. */
  initialToday: string
  email: string
  userId: string
  /** Domains that can actually sign in. Empty means no restriction. */
  allowedDomains: string[]
}) {
  const supabase = useMemo(() => createClient(), [])
  const todayIso = useToday(initialToday)

  const [tasks, setTasks] = useState<Task[]>(initialTasks)
  const [projects, setProjects] = useState<Project[]>(initialProjects)
  const [members, setMembers] = useState<ProjectMember[]>(initialMembers)
  const [notes, setNotes] = useState<TaskNote[]>(initialNotes)
  const [view, setView] = useState<View>({ kind: 'all' })
  /** The shared list whose invite panel is open, if any. */
  const [inviteOpenFor, setInviteOpenFor] = useState<string | null>(null)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [completing, setCompleting] = useState<Set<string>>(new Set())
  const [enteringId, setEnteringId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [enteringProjectId, setEnteringProjectId] = useState<string | null>(null)
  const [clearedView, setClearedView] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [error, setError] = useState<string | null>(null)

  // --- eggs ---------------------------------------------------------------
  const [theme, setTheme] = useState<Theme>('system')
  const [muted, setMuted] = useState(true)
  const [focus, setFocus] = useState(false)
  const [takeover, setTakeover] = useState<TakeoverContent | null>(null)
  const [nudge, setNudge] = useState<Nudge | null>(null)
  const [restoringId, setRestoringId] = useState<string | null>(null)
  const [resetCapture, setResetCapture] = useState(0)
  const [idling, setIdling] = useState(false)
  const [showLifetime, setShowLifetime] = useState(false)
  const combo = useRef<number[]>([])

  useEffect(() => {
    if (!showLifetime) return
    const id = setTimeout(() => setShowLifetime(false), 2400)
    return () => clearTimeout(id)
  }, [showLifetime])

  const lastNudge = useRef<{ text: string; at: number } | null>(null)

  /**
   * Swallows an identical line repeated in quick succession. Completing the
   * oldest task promotes the next one to oldest, so clearing a backlog would
   * otherwise say "that one took 10 days" over and over and stop meaning
   * anything.
   */
  const showNudge = useCallback((next: Nudge) => {
    const now = Date.now()
    const last = lastNudge.current
    // Never swallow one with an action: burying two tasks with the same title
    // would otherwise lose the second undo.
    if (!next.action && last && last.text === next.text && now - last.at < 10_000) return
    lastNudge.current = { text: next.text, at: now }
    setNudge(next)
  }, [])

  useEffect(() => {
    if (!nudge) return
    const id = setTimeout(() => setNudge(null), nudge.ms ?? NUDGE_MS)
    return () => clearTimeout(id)
  }, [nudge])

  /** One takeover at a time — a queue of full-page moments would be a pile-up. */
  const queueTakeover = useCallback((content: TakeoverContent) => {
    setTakeover((current) => current ?? content)
  }, [])

  /**
   * Anything discovered or earned takes the whole screen and holds long enough
   * to actually read. Functional feedback — a duplicate warning, an undo
   * confirmation — stays inline via showNudge; taking the screen away from
   * someone mid-capture would fight the two-second target.
   */
  const celebrate = useCallback(
    (content: Omit<TakeoverContent, 'ms' | 'tone'>) => {
      queueTakeover({ ...content, ms: 3200, tone: 'burst' })
    },
    [queueTakeover],
  )

  // Read after mount, never during render: localStorage does not exist on the
  // server and reading it in render would mismatch on hydration.
  useEffect(() => {
    setTheme(storedTheme())
    setFocus(storedFocus())
    setMuted(storedMuted())
  }, [])

  // 'system' leaves the attribute off so prefers-color-scheme decides.
  useEffect(() => {
    const root = document.documentElement
    if (theme === 'system') delete root.dataset.theme
    else root.dataset.theme = theme
  }, [theme])

  /**
   * Deliberately not written as a state updater. React double-invokes those in
   * development to flush out impure ones, which plays the sound twice — the
   * exact class of bug that check exists to find.
   */
  const toggleMute = useCallback(() => {
    const next = !muted
    setMuted(next)
    storeMuted(next)
    // Play it as it is switched on, so the toggle demonstrates itself instead
    // of making you go and finish a task to find out.
    if (!next) playKill()
  }, [muted])

  const cycleTheme = useCallback(() => {
    setTheme((current) => {
      const next: Theme =
        current === 'system' ? 'light' : current === 'light' ? 'dark' : 'system'
      storeTheme(next)
      return next
    })
  }, [])

  // Repointed. It used to unlock a dark theme, which is now a first-class
  // preference in the sidebar — a secret revealing something already on screen
  // is not a secret. It hides everything but the list instead.
  useKonami(
    useCallback(() => {
      setFocus((current) => {
        const next = !current
        storeFocus(next)
        celebrate({
          kicker: reactions.eggKicker,
          title: next ? reactions.focusOn : reactions.focusOff,
          subtitle: next ? reactions.focusOnSubtitle : reactions.focusOffSubtitle,
        })
        return next
      })
      // The sequence ends in "b a", which lands in the autofocused capture box.
      setResetCapture((n) => n + 1)
    }, [celebrate]),
  )

  /**
   * A way out of focus mode that is not a ten-key sequence.
   *
   * Konami is a fine way in — finding it is the point — but it is a bad way
   * out: miskey it once and the sidebar is gone with nothing on screen saying
   * how to get it back. Esc is what everyone tries first.
   *
   * It escalates rather than competing with capture's own Esc. While the
   * field has focus that one blurs it; this only fires once focus is out of a
   * field, so the second Esc leaves focus mode.
   */
  useEffect(() => {
    if (!focus) return

    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      const target = event.target as HTMLElement | null
      if (
        target &&
        (target.isContentEditable ||
          /^(input|textarea|select)$/i.test(target.tagName))
      ) {
        return
      }
      setFocus(false)
      storeFocus(false)
    }

    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [focus])

  useIdle(
    IDLE_MS,
    !idling && !takeover,
    useCallback(() => setIdling(true), []),
  )

  useEffect(() => {
    if (!idling) return
    const wake = () => setIdling(false)
    const events = ['keydown', 'mousedown', 'wheel', 'touchstart'] as const
    events.forEach((e) => window.addEventListener(e, wake, { passive: true }))
    return () => events.forEach((e) => window.removeEventListener(e, wake))
  }, [idling])

  // Once per calendar day, and once ever for an anniversary. Both claim their
  // slot in localStorage as they fire, so neither repeats on a refresh.
  useEffect(() => {
    const years = claimAnniversary(initialTasks)
    if (years) {
      queueTakeover({
        kicker: reactions.anniversaryKicker,
        title: reactions.anniversary(years),
        subtitle: reactions.anniversarySubtitle(
          initialTasks.filter((t) => t.completed_at).length,
        ),
        ms: 3600,
        tone: 'burst',
      })
      return
    }
    if (claimFirstOpenOfDay()) {
      queueTakeover({
        kicker: reactions.morningKicker,
        title: new Date().toLocaleDateString(undefined, {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
        }),
        subtitle: reactions.morningSubtitle,
        ms: 2800,
      })
    }
  }, [initialTasks, queueTakeover])

  /**
   * The rot meter, explained once, the first time anything in the list has
   * actually gone stale. Explaining it on day one would be explaining
   * something that has not happened yet.
   */
  const [rotExplainer, setRotExplainer] = useState(false)
  const rotChecked = useRef(false)

  useEffect(() => {
    if (rotChecked.current) return
    const anyStale = tasks.some(
      (task) => rotOf(task, todayIso).stage !== 'fresh',
    )
    if (!anyStale) return
    rotChecked.current = true
    if (claimRotExplainer()) setRotExplainer(true)
  }, [tasks, todayIso])

  // --- shared lists --------------------------------------------------------

  const activeMembers = useMemo(
    () => members.filter((m) => m.status === 'active' && m.user_id),
    [members],
  )

  /**
   * Who is looking, which lists are shared oofs, and which are yours.
   *
   * Both answers come from the project row rather than from the membership
   * table. "Shared" used to be inferred — a second active member made it so —
   * which meant a list changed category because of something somebody else
   * did, and a brand new shared oof sat under "projects" until the first
   * person accepted. It is a property of the list now, set when it is made.
   *
   * Ownership reads projects.user_id, which is the same answer the database's
   * is_project_owner() gives (005's trigger writes the owner row from exactly
   * this column) and is true the instant the insert returns, with no second
   * round trip.
   */
  const scope = useMemo<Scope>(() => {
    const sharedProjectIds = new Set<string>()
    const owned = new Set<string>()
    for (const project of projects) {
      if (project.is_shared) sharedProjectIds.add(project.id)
      if (project.user_id === userId) owned.add(project.id)
    }
    return { userId, sharedProjectIds, ownedProjectIds: owned }
  }, [projects, userId])

  /** Display names, keyed by user id. Email local part, which is what @ takes. */
  const people = useMemo(() => {
    const map = new Map<string, { handle: string; label: string; initials: string }>()
    for (const m of activeMembers) {
      if (!m.user_id || map.has(m.user_id)) continue
      const handle = m.invited_email.split('@')[0].toLowerCase()
      // "abdul.dayan" reads as "abdul dayan" — the dot is an address, not a name.
      const label = handle.replace(/[._-]+/g, ' ')
      const initials = label
        .split(' ')
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase() ?? '')
        .join('')
      map.set(m.user_id, { handle, label, initials })
    }
    return map
  }, [activeMembers])

  /** Everyone a task could be handed to, per list. Active members only. */
  const assignable = useMemo(
    () =>
      activeMembers.map((m) => ({
        userId: m.user_id as string,
        handle: people.get(m.user_id as string)?.handle ?? '',
        label: people.get(m.user_id as string)?.label ?? '',
        projectId: m.project_id,
        isSelf: m.user_id === userId,
      })),
    [activeMembers, people, userId],
  )

  /** Active members of a list, for the assignee picker on a row. */
  const membersOf = useCallback(
    (projectId: string | null) =>
      projectId
        ? activeMembers
            .filter((m) => m.project_id === projectId)
            .map((m) => ({
              userId: m.user_id as string,
              label: people.get(m.user_id as string)?.label ?? m.invited_email,
            }))
        : [],
    [activeMembers, people],
  )

  /**
   * May you change this task's words, date or burial?
   *
   * Mirrors the trigger in 005 rather than guessing: your own, or anything in
   * a list you own. A member looking at somebody else's task can still tick it
   * done and still say something in the thread — this gates editing alone. The
   * database refuses either way; this is so the UI does not offer a control
   * that would fail.
   */
  const canEdit = useCallback(
    (task: Task) => {
      if (task.created_by === userId || task.user_id === userId) return true
      return Boolean(task.project_id && scope.ownedProjectIds.has(task.project_id))
    },
    [userId, scope],
  )

  const notesByTask = useMemo(() => {
    const map = new Map<string, TaskNote[]>()
    for (const note of notes) {
      const list = map.get(note.task_id)
      if (list) list.push(note)
      else map.set(note.task_id, [note])
    }
    return map
  }, [notes])

  const notesOf = useCallback(
    (taskId: string) => notesByTask.get(taskId) ?? [],
    [notesByTask],
  )


  /**
   * Re-read everything from the database.
   *
   * The brief asks for no realtime sync: a refresh on load and when the window
   * comes back is enough, and it is also the only option that stays inside the
   * free tier, since realtime channels are the thing that gets metered.
   *
   * This replaces state rather than merging, so anything someone else changed
   * wins. That is right for a shared list: the database is the truth, and the
   * optimistic copy held here was only ever a guess about what it would say.
   */
  const refresh = useCallback(async () => {
    // Signed out, or the session lapsed while the tab was in the background.
    // Every query below would come back empty and perfectly valid, and the
    // screen would quietly empty itself — which reads as having lost your
    // work rather than as having been logged out.
    const { data: claims } = await supabase.auth.getClaims()
    if (!claims?.claims) return

    const [t, p, m, n] = await Promise.all([
      supabase
        .from('tasks')
        .select('*')
        .order('position', { ascending: true, nullsFirst: false })
        .order('created_at', { ascending: false }),
      supabase.from('projects').select('*').eq('archived', false)
        .order('created_at', { ascending: true }),
      supabase.from('project_members').select('*')
        .order('created_at', { ascending: true }),
      supabase.from('task_notes').select('*')
        .order('created_at', { ascending: true }),
    ])
    // All of it or none of it. A half-applied refresh would pair a fresh task
    // list with a stale membership list, and the scope derived from the two
    // decides what you are allowed to see — so getting it half right is worse
    // than not refreshing at all.
    if (t.error || p.error || m.error || n.error) return

    setTasks((t.data ?? []) as Task[])
    setProjects((p.data ?? []) as Project[])
    setMembers((m.data ?? []) as ProjectMember[])
    setNotes((n.data ?? []) as TaskNote[])
  }, [supabase])

  useEffect(() => {
    // Only when the tab is actually shown again. A blur alone means they
    // clicked something else on the same screen, which is not worth a refetch.
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    window.addEventListener('focus', onVisible)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('focus', onVisible)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [refresh])

  const visible = useMemo(() => {
    const selected = selectTasks(tasks, view, scope)
    const q = query.trim().toLowerCase()
    if (view.kind !== 'done' || !q) return selected

    // Notes are searched too — the useful detail is often there rather than in
    // a title written in two seconds.
    return selected.filter(
      (task) =>
        task.title.toLowerCase().includes(q) ||
        (task.notes ?? '').toLowerCase().includes(q),
    )
  }, [tasks, view, query, scope])

  const counts = useMemo(() => {
    const base = openCounts(tasks, scope)
    return {
      ...base,
      done: tasks.filter(
        (t) => t.completed_at && !t.buried_at && reachesPersonalViews(t, scope),
      ).length,
    }
  }, [tasks, scope])

  /** The kill count. Counted from completed_at, the same source as Wrapped. */
  const killsThisWeek = useMemo(() => {
    const from = addDaysISO(todayIso, -6)
    return tasks.filter(
      (t) => t.completed_at && isoFromTimestamp(t.completed_at) >= from,
    ).length
  }, [tasks, todayIso])

  const buried = useMemo(() => selectBuried(tasks, scope), [tasks, scope])

  const project =
    view.kind === 'project'
      ? (projects.find((p) => p.id === view.projectId) ?? null)
      : null

  /**
   * Opening a shared list is what marks it read.
   *
   * Through a ref because selectView is declared before markListSeen and is
   * passed to the sidebar, which must not get a new function on every render.
   */
  const seenRef = useRef<(projectId: string) => void>(() => {})

  const selectView = useCallback((next: View) => {
    setClearedView(null)
    setQuery('')
    setView(next)
    if (next.kind === 'project') seenRef.current(next.projectId)
  }, [])

  /**
   * The record behind the kill count and Wrapped.
   *
   * Fire and forget on purpose. The task is the thing that matters; a capture
   * that failed because its audit line failed would be the wrong trade, and
   * there is nothing useful to tell anyone about a missing event.
   *
   * Completions are the one transition deliberately not recorded: a task
   * toggled done, undone and done again would log two of them, the table is
   * append-only by design, and the count would be permanently wrong. Kills are
   * counted from tasks.completed_at instead. Everything a column cannot
   * reconstruct — a second burial, a resurrection, a verdict in the sweep —
   * goes here.
   */
  const logEvents = useCallback(
    (entries: { task_id: string; type: TaskEventType }[]) => {
      if (entries.length === 0) return
      void supabase
        .from('task_events')
        .insert(entries.map((entry) => ({ ...entry, user_id: userId })))
    },
    [supabase, userId],
  )

  /**
   * Takes an array because pasting a list is one confirm for many tasks, and
   * because a #project shared by five of them must be created once rather
   * than five times.
   */
  const createTasks = useCallback(
    async (drafts: Draft[]) => {
      if (drafts.length === 0) return

      const now = new Date().toISOString()

      // New tasks land at the top, in the order they were written, which for a
      // pasted list means the first line stays first.
      const known = tasks
        .map((t) => t.position)
        .filter((n): n is number => n != null)
      const top = known.length
        ? Math.min(...known)
        : POSITION_STEP * (drafts.length + 1)
      const positionAt = (index: number) =>
        top - POSITION_STEP * (drafts.length - index)

      // Show them immediately. A capture that waits on the network does not
      // feel like two seconds even when it is — so the rows go in before the
      // project round trip below, not after it.
      const temps = drafts.map((draft, index) => {
        const optimistic: Task = {
          id: `temp-${crypto.randomUUID()}`,
          user_id: userId,
          project_id: draft.project_id,
          title: draft.title,
          notes: null,
          due_date: draft.due_date,
          priority: draft.priority || null,
          // Who wrote it. The database fills this in too, by trigger, so the
          // optimistic row agrees with what comes back.
          created_by: userId,
          assignee_id: draft.assignee_id,
          completed_at: null,
          created_at: now,
          updated_at: now,
          last_touched_at: now,
          buried_at: null,
          handed_off_to: null,
          handed_off_note: null,
          handed_off_at: null,
          position: positionAt(index),
          // Left unplaced on purpose. A project sorts unplaced tasks above
          // arranged ones, so a new task arrives at the top of its project
          // whether or not that project has been arranged by hand.
          project_position: null,
        }
        return optimistic
      })

      setTasks((prev) => [...temps, ...prev])
      if (temps.length === 1) setEnteringId(temps[0].id)
      setClearedView(null)

      // A #project nobody has made yet. One insert per distinct name, however
      // many of the drafts asked for it.
      const wanted = [
        ...new Set(
          drafts
            .map((d) => d.new_project_name)
            .filter((name): name is string => Boolean(name)),
        ),
      ]

      const madeProjects = new Map<string, string>()
      if (wanted.length > 0) {
        const usedColors = projects.map((p) => p.color)
        const fresh: Project[] = []

        for (const name of wanted) {
          const color = nextColor(usedColors)
          const { data, error } = await supabase
            .from('projects')
            .insert({ user_id: userId, name, color })
            .select()
            .single()

          if (error) {
            // Say so, but carry on and save the tasks without it. Losing the
            // typing because a project could not be made is the worse failure.
            setError(errors.createProject(name, error.message))
            continue
          }

          const project = data as Project
          madeProjects.set(name, project.id)
          fresh.push(project)
          usedColors.push(color)
        }

        if (fresh.length > 0) {
          setProjects((prev) => [...prev, ...fresh])
          setEnteringProjectId(fresh[0].id)
        }
      }

      const resolvedProjectId = (draft: Draft) =>
        draft.new_project_name
          ? madeProjects.get(draft.new_project_name) ?? null
          : draft.project_id

      const { data, error } = await supabase
        .from('tasks')
        .insert(
          drafts.map((draft, index) => ({
            user_id: userId,
            title: draft.title,
            project_id: resolvedProjectId(draft),
            due_date: draft.due_date,
            priority: draft.priority || null,
            position: positionAt(index),
          })),
        )
        .select()

      const tempIds = new Set(temps.map((t) => t.id))

      if (error) {
        setTasks((prev) => prev.filter((t) => !tempIds.has(t.id)))
        setEnteringId(null)
        setError(
          drafts.length === 1
            ? errors.saveTask(drafts[0].title, error.message)
            : errors.saveTasks(error.message),
        )
        return
      }

      const saved = (data as Task[]) ?? []

      // Swapping the temp ids for the real ones remounts the rows. Clearing
      // this first stops the drop-in animation replaying on the replacements.
      setEnteringId(null)
      setTasks((prev) => [...saved, ...prev.filter((t) => !tempIds.has(t.id))])

      logEvents(saved.map((task) => ({ task_id: task.id, type: 'created' as const })))
    },
    [supabase, userId, tasks, projects, logEvents],
  )

  const toggleTask = useCallback(
    async (task: Task) => {
      const completedAt = task.completed_at ? null : new Date().toISOString()
      const previous = task.completed_at

      // Write and animate at the same time, so the animation is spent on
      // feedback rather than added on top of the round trip.
      const write = supabase
        .from('tasks')
        .update({ completed_at: completedAt })
        .eq('id', task.id)

      if (completedAt) {
        const after = tasks.map((t) =>
          t.id === task.id ? { ...t, completed_at: completedAt } : t,
        )
        // Was this the one that emptied the view? Decide before the row leaves.
        if (selectTasks(after, view, scope).length === 0) {
          setClearedView(viewKey(view))
        }

        // Emptying the entire list is the rarest thing that happens here, and
        // until now it got exactly the same treatment as clearing three tasks
        // in Today.
        if (selectTasks(after, { kind: 'all' }, scope).length === 0) {
          celebrate({
            kicker: reactions.allClearKicker,
            title: reactions.allClear,
            subtitle: reactions.allClearSubtitle,
          })
        }

        const finished = completedCount(after)
        if (finished > 0 && finished % MILESTONE_EVERY === 0) {
          celebrate({
            kicker: reactions.milestoneKicker,
            title: reactions.milestone(finished),
            subtitle: reactions.milestoneSubtitle,
          })
        } else {
          // Chain completions that land close together, otherwise fall back to
          // a remark about this particular task.
          const now = Date.now()
          combo.current = [...combo.current, now].filter(
            (t) => now - t < COMBO_WINDOW_MS,
          )
          if (combo.current.length >= COMBO_TARGET) {
            celebrate({
              kicker: reactions.comboKicker,
              title: reactions.combo(combo.current.length),
              subtitle: reactions.comboSubtitle,
            })
          } else {
            const remark = completionRemark(task, oldestOpenId(tasks))
            if (remark?.big) {
              celebrate({
                kicker: reactions.oldestKicker,
                title: remark.text,
                subtitle: reactions.oldestSubtitle,
              })
            } else if (remark) {
              showNudge({ text: remark.text })
            }
          }
        }

        // Sound and animation start together. The sound is gated on the mute
        // toggle only: it is not motion, and someone who asked for less motion
        // has not asked for less audio.
        if (!muted) playKill()

        setCompleting((prev) => new Set(prev).add(task.id))
        await new Promise((resolve) => setTimeout(resolve, COMPLETE_MS))
        setCompleting((prev) => {
          const next = new Set(prev)
          next.delete(task.id)
          return next
        })
      } else {
        // Putting one back. Play the completion in reverse so it reads as an
        // undo rather than the row silently reappearing.
        setRestoringId(task.id)
        showNudge({ text: reactions.undoHint })
        await new Promise((resolve) => setTimeout(resolve, RESTORE_MS))
        setRestoringId(null)
      }

      setTasks((prev) =>
        prev.map((t) =>
          t.id === task.id ? { ...t, completed_at: completedAt } : t,
        ),
      )

      const { error } = await write
      if (error) {
        setTasks((prev) =>
          prev.map((t) =>
            t.id === task.id ? { ...t, completed_at: previous } : t,
          ),
        )
        setClearedView(null)
        setError(`Could not update that task — ${error.message}`)
      }
    },
    [supabase, tasks, view, scope, muted, showNudge, celebrate],
  )

  /** Resolves true when the write landed, so the row can confirm it visibly. */
  const updateTask = useCallback(
    async (id: string, patch: Partial<Task>): Promise<boolean> => {
      const before = tasks.find((t) => t.id === id)
      if (!before) return false

      const touched = TOUCHING_FIELDS.some((field) => field in patch)
      const full: Partial<Task> = touched
        ? { ...patch, last_touched_at: new Date().toISOString() }
        : patch

      setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, ...full } : t)))

      const { error } = await supabase.from('tasks').update(full).eq('id', id)
      if (error) {
        setTasks((prev) => prev.map((t) => (t.id === id ? before : t)))
        setError(`Could not save that change — ${error.message}`)
        return false
      }

      // A reschedule is a verdict on a task, and the sweep's tally depends on
      // the record. Nothing else in a patch is worth an event.
      if ('due_date' in patch) {
        logEvents([{ task_id: id, type: 'rescheduled' }])
      }
      return true
    },
    [supabase, tasks, logEvents],
  )

  /**
   * Burying: what the delete button now does.
   *
   * Nothing is destroyed. The row leaves every list, a tombstone appears in the
   * graveyard, and the toast offers one click back. There is no confirm dialog
   * precisely because there is nothing to confirm — the brief reserves the only
   * dialog in the app for the one action that is genuinely final.
   */
  const buryTask = useCallback(
    async (id: string) => {
      const task = tasks.find((t) => t.id === id)
      if (!task) return

      const buriedAt = new Date().toISOString()

      // Start the write and the collapse together, so the animation is spent on
      // feedback rather than added on top of the round trip.
      const write = supabase
        .from('tasks')
        .update({ buried_at: buriedAt })
        .eq('id', id)

      setDeletingId(id)
      await new Promise((resolve) => setTimeout(resolve, DELETE_MS))
      setDeletingId(null)
      setTasks((prev) =>
        prev.map((t) => (t.id === id ? { ...t, buried_at: buriedAt } : t)),
      )

      const { error } = await write
      if (error) {
        setTasks((prev) =>
          prev.map((t) => (t.id === id ? { ...t, buried_at: null } : t)),
        )
        setError(`Could not bury that task — ${error.message}`)
        return
      }

      logEvents([{ task_id: id, type: 'buried' }])
      showNudge({
        text: graveyardCopy.buried(task.title),
        ms: NUDGE_ACTION_MS,
        action: { label: graveyardCopy.undo, run: () => void unbury(id) },
      })
    },
    // `unbury` is declared below and is stable; referencing it through the
    // closure keeps the pair readable without a forward-declared ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [supabase, tasks, logEvents, showNudge],
  )

  /**
   * Straight back to where it was, with its rot untouched.
   *
   * Undo and resurrect are deliberately different: undo says the burial was a
   * mistake, so the task returns exactly as it was and logs nothing. Resurrect
   * says you have changed your mind, so it comes back fresh and goes on the
   * record.
   */
  const unbury = useCallback(
    async (id: string) => {
      setTasks((prev) =>
        prev.map((t) => (t.id === id ? { ...t, buried_at: null } : t)),
      )
      setRestoringId(id)
      setTimeout(() => setRestoringId(null), RESTORE_MS)

      const { error } = await supabase
        .from('tasks')
        .update({ buried_at: null })
        .eq('id', id)

      if (error) {
        setError(`Could not bring that back — ${error.message}`)
        return
      }
      showNudge({ text: graveyardCopy.undone })
    },
    [supabase, showNudge],
  )

  /** Out of the graveyard and back on the list, fresh, on the record. */
  const resurrectTask = useCallback(
    async (id: string) => {
      const task = tasks.find((t) => t.id === id)
      if (!task) return

      const now = new Date().toISOString()
      const patch = { buried_at: null, last_touched_at: now }

      setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)))

      const { error } = await supabase.from('tasks').update(patch).eq('id', id)
      if (error) {
        setTasks((prev) =>
          prev.map((t) =>
            t.id === id
              ? { ...t, buried_at: task.buried_at, last_touched_at: task.last_touched_at }
              : t,
          ),
        )
        setError(`Could not resurrect that task — ${error.message}`)
        return
      }

      logEvents([{ task_id: id, type: 'resurrected' }])
      showNudge({ text: graveyardCopy.resurrected(task.title) })
    },
    [supabase, tasks, logEvents, showNudge],
  )

  /**
   * Handing a task to someone.
   *
   * It stays buried — it is not on your list either way — but it leaves the
   * graveyard and appears in its project's record instead, because "Sara has
   * this" is a different fact from "I gave up on this".
   */
  const handOffTask = useCallback(
    async (id: string, name: string, note: string | null) => {
      const task = tasks.find((t) => t.id === id)
      if (!task) return

      const now = new Date().toISOString()
      const patch = {
        handed_off_to: name,
        handed_off_note: note,
        handed_off_at: now,
        // Buried as well, for a task handed off straight from an open list.
        buried_at: task.buried_at ?? now,
      }

      setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)))

      const { error } = await supabase.from('tasks').update(patch).eq('id', id)
      if (error) {
        setTasks((prev) => prev.map((t) => (t.id === id ? task : t)))
        setError(`Could not hand that over — ${error.message}`)
        return
      }

      logEvents([{ task_id: id, type: 'handed_off' }])
      showNudge({ text: graveyardCopy.handedOff(name) })
    },
    [supabase, tasks, logEvents, showNudge],
  )

  /** They did not do it. Back to you, fresh, with the handoff cleared. */
  const takeBackTask = useCallback(
    async (id: string) => {
      const task = tasks.find((t) => t.id === id)
      if (!task) return

      const patch = {
        handed_off_to: null,
        handed_off_note: null,
        handed_off_at: null,
        buried_at: null,
        last_touched_at: new Date().toISOString(),
      }

      setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)))

      const { error } = await supabase.from('tasks').update(patch).eq('id', id)
      if (error) {
        setTasks((prev) => prev.map((t) => (t.id === id ? task : t)))
        setError(`Could not take that back — ${error.message}`)
        return
      }
      showNudge({ text: cockpitCopy.takenBack })
    },
    [supabase, tasks, showNudge],
  )

  /**
   * The only thing in this app that destroys data, reachable only from a
   * tombstone and only behind the one confirm dialog that exists. The event
   * rows go with it: task_events cascades on delete.
   */
  const deleteForever = useCallback(
    async (id: string) => {
      const before = tasks
      setTasks((prev) => prev.filter((t) => t.id !== id))

      const { error } = await supabase.from('tasks').delete().eq('id', id)
      if (error) {
        setTasks(before)
        setError(`Could not delete that task — ${error.message}`)
        return
      }
      showNudge({ text: graveyardCopy.foreverDone })
    },
    [supabase, tasks, showNudge],
  )

  /* --- the sweep's three verdicts ---------------------------------------- */

  /** Keep: the rot clock goes back to zero and nothing else changes. */
  const keepTask = useCallback(
    async (id: string) => {
      const before = tasks.find((t) => t.id === id)
      if (!before) return

      const now = new Date().toISOString()
      setTasks((prev) =>
        prev.map((t) => (t.id === id ? { ...t, last_touched_at: now } : t)),
      )

      const { error } = await supabase
        .from('tasks')
        .update({ last_touched_at: now })
        .eq('id', id)

      if (error) {
        // Put the rot back. A keep that silently failed would drop the task
        // out of the queue and quietly leave it rotting until next week.
        setTasks((prev) =>
          prev.map((t) =>
            t.id === id ? { ...t, last_touched_at: before.last_touched_at } : t,
          ),
        )
        setError(`Could not keep that one — ${error.message}`)
        return
      }
      logEvents([{ task_id: id, type: 'kept' }])
    },
    [supabase, tasks, logEvents],
  )

  /** Reschedule: a new date, which also counts as touching it. */
  const rescheduleTask = useCallback(
    (id: string, date: string) => {
      void updateTask(id, { due_date: date })
    },
    [updateTask],
  )

  /** Updates the project's status line and stamps when that happened. */
  const setStatusLine = useCallback(
    (id: string, line: string | null) => {
      void updateProject(id, {
        status_line: line,
        status_updated_at: new Date().toISOString(),
      })
    },
    // updateProject is declared below; it is a stable useCallback.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  /**
   * Drops a task into a new slot. `toIndex` indexes the visible list with the
   * dragged row already removed, which is the only indexing that stays correct
   * whether it moved up or down.
   */
  const reorderTask = useCallback(
    async (id: string, toIndex: number, siblings: Task[]) => {
      // Which order is on screen is which order a drop is rearranging. "all"
      // keeps one global order; a project keeps its own, so arranging a
      // project does not quietly reshuffle "all" behind you.
      const field = view.kind === 'project' ? 'project_position' : 'position'
      const valueOf = (task: Task) =>
        field === 'position' ? task.position : task.project_position

      const ordered = siblings.filter((t) => t.id !== id)

      /**
       * Writes one number to every row of the list, in the order given.
       *
       * Rolls the whole list back together if any single write fails. A
       * partial order is worse than the old one: half the rows would move and
       * the other half would not, and nothing on screen would say so.
       */
      const writeAll = async (rows: Task[]) => {
        const spaced = rows.map((task, index) => ({
          ...task,
          [field]: (index + 1) * POSITION_STEP,
        }))
        setTasks((all) => all.map((t) => spaced.find((sp) => sp.id === t.id) ?? t))

        const results = await Promise.all(
          spaced.map((t) =>
            supabase
              .from('tasks')
              .update({ [field]: (t as Task & Record<string, number>)[field] })
              .eq('id', t.id),
          ),
        )

        const failed = results.find((r) => r.error)
        if (failed?.error) {
          setTasks((all) => all.map((t) => rows.find((r) => r.id === t.id) ?? t))
          setError(`Could not save that order - ${failed.error.message}`)
          return false
        }
        return true
      }

      // A project has no manual order until somebody makes one, so the first
      // drop has no numbers to find a midpoint between. It writes the whole
      // list once, in its finished order; every drop after this one is a
      // single write again.
      if (siblings.some((t) => valueOf(t) == null)) {
        const moved = siblings.find((t) => t.id === id)
        if (!moved) return
        await writeAll([
          ...ordered.slice(0, toIndex),
          moved,
          ...ordered.slice(toIndex),
        ])
        return
      }

      const prev = valueOf(ordered[toIndex - 1] ?? ({} as Task)) ?? null
      const next = valueOf(ordered[toIndex] ?? ({} as Task)) ?? null

      // Halving the gap forever eventually runs out of float. Dropping onto the
      // same seam ~50 times gets here; spacing the whole view out again costs
      // one write per row, and only then.
      if (prev != null && next != null && Math.abs(next - prev) < 1e-6) {
        await writeAll(siblings)
        showNudge({ text: reactions.reordered })
        return
      }

      const position = positionBetween(prev, next)
      const dragged = tasks.find((t) => t.id === id)
      const before = dragged ? valueOf(dragged) : null

      setTasks((all) =>
        all.map((t) => (t.id === id ? { ...t, [field]: position } : t)),
      )

      const { error } = await supabase
        .from('tasks')
        .update({ [field]: position })
        .eq('id', id)

      if (error) {
        setTasks((all) =>
          all.map((t) => (t.id === id ? { ...t, [field]: before } : t)),
        )
        setError(`Could not move that task - ${error.message}`)
      }
    },
    [supabase, tasks, showNudge, view],
  )

  /**
   * The next invitation to show, if any.
   *
   * Oldest first, one at a time: being added to three lists at once should
   * feel like three cards arriving, not a stack to clear. The owner is
   * excluded here as well as by the timestamp the trigger sets, because the
   * one thing this must never do is invite somebody to their own list.
   */
  const pendingInvitation = useMemo(() => {
    const mine = members
      .filter(
        (m) =>
          m.user_id === userId &&
          m.status === 'active' &&
          m.role === 'member' &&
          m.welcomed_at == null,
      )
      .sort((a, b) => a.created_at.localeCompare(b.created_at))

    for (const membership of mine) {
      const project = projects.find((p) => p.id === membership.project_id)
      if (!project) continue
      const owner = activeMembers.find(
        (m) => m.project_id === membership.project_id && m.role === 'owner',
      )
      return {
        projectId: project.id,
        listName: project.name,
        ownerName: owner?.user_id
          ? (people.get(owner.user_id)?.label ?? sharedCopy.assignUnknown)
          : sharedCopy.assignUnknown,
      }
    }
    return null
  }, [members, projects, activeMembers, people, userId])

  /**
   * Record that the invitation has been seen.
   *
   * Written through a function for the same reason as the rest of the
   * membership row, and optimistically here so the card leaves on the click
   * rather than after a round trip. If the write fails the card would return
   * on the next load, which is the harmless direction for this to fail in.
   */
  const markWelcomed = useCallback(
    async (projectId: string) => {
      const stamp = new Date().toISOString()
      setMembers((all) =>
        all.map((m) =>
          m.project_id === projectId && m.user_id === userId
            ? { ...m, welcomed_at: stamp }
            : m,
        ),
      )
      await supabase.rpc('mark_list_welcomed', { p_project: projectId })
    },
    [supabase, userId],
  )

  /**
   * Mark a shared list read.
   *
   * Called when you open one, which is what makes the activity dot go out.
   * Only for lists somebody else is on: a project of your own has nothing to
   * have missed.
   */
  const markListSeen = useCallback(
    async (projectId: string) => {
      if (!scope.sharedProjectIds.has(projectId)) return
      const stamp = new Date().toISOString()
      setMembers((all) =>
        all.map((m) =>
          m.project_id === projectId && m.user_id === userId
            ? { ...m, last_seen_at: stamp }
            : m,
        ),
      )
      await supabase.rpc('mark_list_seen', { p_project: projectId })
    },
    [supabase, userId, scope],
  )

  /**
   * Which shared lists have something new in them.
   *
   * "New" means somebody else did it: your own writes are not news to you, and
   * a dot that lit up because of your own last task would teach people to
   * ignore it. Measured against last_seen_at on your own membership.
   */
  useEffect(() => {
    seenRef.current = (projectId: string) => void markListSeen(projectId)
  }, [markListSeen])

  /**
   * Which shared lists have something new in them.
   *
   * "New" has to mean somebody else did it. A dot that lights up because of
   * your own last edit teaches people to ignore dots, which is worse than not
   * having one.
   *
   * That rules out last_touched_at, which looked like the obvious signal and
   * is not: every edit bumps it, your own included, and the note trigger bumps
   * it again, so it would light on your own typing and double-count threads.
   *
   * What is left is what the schema can actually attribute. A task carries
   * created_by and a note carries author_id, so both are exact. A completion
   * carries only completed_at — the schema has never recorded who ticked a
   * box — so it is approximated by excluding the tasks you are most likely to
   * have ticked yourself: the ones you wrote or were given. The cost is a
   * missed dot when somebody finishes a task of yours, which is the right way
   * round to be wrong.
   */
  const unseenProjectIds = useMemo(() => {
    const unseen = new Set<string>()
    for (const projectId of scope.sharedProjectIds) {
      const mine = members.find(
        (m) => m.project_id === projectId && m.user_id === userId,
      )
      if (!mine) continue
      const since = mine.last_seen_at
      const after = (stamp: string | null) =>
        Boolean(stamp) && (!since || (stamp as string) > since)

      const somethingNew = 
        tasks.some((task) => {
          if (task.project_id !== projectId) return false
          // Somebody else put it here.
          if (task.created_by !== userId && after(task.created_at)) return true
          // Somebody finished something that was not yours to finish.
          return (
            task.created_by !== userId &&
            task.assignee_id !== userId &&
            after(task.completed_at)
          )
        }) ||
        notes.some(
          (note) =>
            note.author_id !== userId &&
            after(note.created_at) &&
            tasks.some(
              (t) => t.id === note.task_id && t.project_id === projectId,
            ),
        )

      if (somethingNew) unseen.add(projectId)
    }
    return unseen
  }, [scope, members, tasks, notes, userId])

  // --- membership ----------------------------------------------------------

  /**
   * Invite somebody by email.
   *
   * No email is sent — the brief rules out a sending service, and keeping to
   * the free tier is the reason. Dan tells them himself; the row sits pending
   * until they next open Oof, where claim_invites turns it into a membership.
   *
   * The domain is checked here because an invite to an address that cannot
   * pass the sign-in gate would never activate, and would look to Dan exactly
   * like one that simply had not been accepted yet.
   */
  const inviteMember = useCallback(
    async (projectId: string, rawEmail: string) => {
      const address = rawEmail.trim().toLowerCase()
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
        setError(sharedCopy.inviteBadEmail)
        return false
      }
      if (address === email.toLowerCase()) {
        setError(sharedCopy.inviteSelf)
        return false
      }
      const domain = address.split('@').pop() ?? ''
      const permitted =
        allowedDomains.length === 0 ||
        allowedDomains.some((d) => domain === d || domain.endsWith(`.${d}`))
      if (!permitted) {
        setError(sharedCopy.inviteNotArbisoft)
        return false
      }
      if (
        members.some(
          (m) =>
            m.project_id === projectId &&
            m.invited_email.toLowerCase() === address,
        )
      ) {
        setError(sharedCopy.inviteAlready)
        return false
      }

      const { data, error: failed } = await supabase
        .from('project_members')
        .insert({
          project_id: projectId,
          invited_email: address,
          role: 'member',
          status: 'pending',
        })
        .select()
        .single()

      if (failed) {
        setError(`${sharedCopy.inviteFailed} - ${failed.message}`)
        return false
      }
      setMembers((all) => [...all, data as ProjectMember])
      return true
    },
    [supabase, members, email, allowedDomains],
  )

  /**
   * Remove somebody. Their access ends immediately, because it was never
   * cached anywhere — the policies read the membership row that just went.
   *
   * Their tasks stay and come loose from them, which the database does by
   * trigger rather than this function, so it holds for a direct API call too
   * and can never half-happen.
   */
  const removeMember = useCallback(
    async (memberId: string) => {
      const previous = members
      const row = members.find((m) => m.id === memberId)
      setMembers((all) => all.filter((m) => m.id !== memberId))
      if (row?.user_id) {
        setTasks((all) =>
          all.map((t) =>
            t.project_id === row.project_id && t.assignee_id === row.user_id
              ? { ...t, assignee_id: null }
              : t,
          ),
        )
      }

      const { error: failed } = await supabase
        .from('project_members')
        .delete()
        .eq('id', memberId)

      if (failed) {
        setMembers(previous)
        setError(failed.message)
        void refresh()
      }
    },
    [supabase, members, refresh],
  )

  /** Hand a task to somebody on its list, or take the name off it. */
  const assignTask = useCallback(
    async (taskId: string, assigneeId: string | null) => {
      const previous = tasks
      setTasks((all) =>
        all.map((t) => (t.id === taskId ? { ...t, assignee_id: assigneeId } : t)),
      )

      const { error: failed } = await supabase
        .from('tasks')
        .update({ assignee_id: assigneeId })
        .eq('id', taskId)

      if (failed) {
        setTasks(previous)
        setError(`${sharedCopy.assignFailed} - ${failed.message}`)
      }
    },
    [supabase, tasks],
  )

  // --- notes ---------------------------------------------------------------

  const addNote = useCallback(
    async (taskId: string, body: string) => {
      const trimmed = body.trim()
      if (!trimmed) return
      const { data, error: failed } = await supabase
        .from('task_notes')
        .insert({ task_id: taskId, author_id: userId, body: trimmed.slice(0, 2000) })
        .select()
        .single()
      if (failed) {
        setError(`${sharedCopy.notesFailed} - ${failed.message}`)
        return
      }
      setNotes((all) => [...all, data as TaskNote])
      // Saying something counts as touching the task, so rot resets for
      // everyone. The database does it by trigger; this keeps the copy here in
      // step without a refetch.
      setTasks((all) =>
        all.map((t) =>
          t.id === taskId
            ? { ...t, last_touched_at: (data as TaskNote).created_at }
            : t,
        ),
      )
    },
    [supabase, userId],
  )

  const deleteNote = useCallback(
    async (noteId: string) => {
      const previous = notes
      setNotes((all) => all.filter((n) => n.id !== noteId))
      const { error: failed } = await supabase
        .from('task_notes')
        .delete()
        .eq('id', noteId)
      if (failed) {
        setNotes(previous)
        setError(failed.message)
      }
    },
    [supabase, notes],
  )

  const createProject = useCallback(
    async (name: string) => {
      // Pick the least-used colour rather than letting the column default to a
      // neutral. Otherwise every project renders identically and the dots stop
      // carrying any information.
      const color = nextColor(projects.map((p) => p.color))

      const { data, error } = await supabase
        .from('projects')
        .insert({ user_id: userId, name, color, is_shared: false })
        .select()
        .single()

      if (error) {
        setError(`Could not create that project — ${error.message}`)
        return
      }
      setProjects((prev) => [...prev, data as Project])
      setEnteringProjectId((data as Project).id)
    },
    [supabase, userId, projects],
  )

  /**
   * Make a shared oof, open it, and open the invite panel on top of it.
   *
   * The three happen together on purpose. A shared list with nobody in it is
   * not yet the thing you asked for, so naming it leads straight to the only
   * question that matters next, rather than leaving you on an empty page to
   * work out where invitations live.
   *
   * The owner membership row is written by a trigger in 005, so it does not
   * exist in the response to this insert. It is read back before the panel
   * opens: the panel lists who is on the list, and opening it on an empty
   * list would say, wrongly, that you are not on your own.
   */
  const createSharedOof = useCallback(
    async (name: string) => {
      const color = nextColor(projects.map((p) => p.color))

      const { data, error } = await supabase
        .from('projects')
        .insert({ user_id: userId, name, color, is_shared: true })
        .select()
        .single()

      if (error) {
        setError(`Could not create that shared oof — ${error.message}`)
        return
      }

      const project = data as Project
      setProjects((prev) => [...prev, project])

      const { data: rows } = await supabase
        .from('project_members')
        .select('*')
        .eq('project_id', project.id)
      if (rows) setMembers((all) => [...all, ...(rows as ProjectMember[])])

      setView({ kind: 'project', projectId: project.id })
      setInviteOpenFor(project.id)
    },
    [supabase, userId, projects],
  )

  const updateProject = useCallback(
    async (id: string, patch: Partial<Project>) => {
      const before = projects.find((p) => p.id === id)
      if (!before) return

      setProjects((prev) =>
        prev.map((p) => (p.id === id ? { ...p, ...patch } : p)),
      )

      const { error } = await supabase
        .from('projects')
        .update(patch)
        .eq('id', id)

      if (error) {
        setProjects((prev) => prev.map((p) => (p.id === id ? before : p)))
        setError(`Could not save that project — ${error.message}`)
      }
    },
    [supabase, projects],
  )

  const deleteProject = useCallback(
    async (id: string) => {
      const previousProjects = projects
      const previousTasks = tasks

      setProjects((prev) => prev.filter((p) => p.id !== id))

      // Mirror the foreign key's ON DELETE SET NULL locally. Without this the
      // rows keep pointing at a project that no longer exists and the metadata
      // line renders nothing until a reload. Tasks are never deleted here —
      // losing work because someone tidied up their projects is the worst
      // possible bug in a tool people are learning to trust.
      setTasks((prev) =>
        prev.map((t) => (t.project_id === id ? { ...t, project_id: null } : t)),
      )

      if (view.kind === 'project' && view.projectId === id) {
        setView({ kind: 'all' })
      }

      const { error } = await supabase.from('projects').delete().eq('id', id)
      if (error) {
        setProjects(previousProjects)
        setTasks(previousTasks)
        setError(`Could not delete that project — ${error.message}`)
      }
    },
    [supabase, projects, tasks, view],
  )

  const signOut = useCallback(async () => {
    // Hold the farewell briefly rather than jumping straight to /login, which
    // reads like the app crashed.
    queueTakeover({
      kicker: reactions.signOutKicker,
      title: reactions.signOut,
      ms: 1800,
    })
    await supabase.auth.signOut()
    setTimeout(() => {
      window.location.href = '/login'
    }, 1600)
  }, [supabase, queueTakeover])

  // Lowercase throughout: UI copy is lowercase by design, not by oversight.
  const TITLES: Record<View['kind'], string> = {
    all: nav.all,
    today: nav.today,
    done: nav.done,
    project: project?.name ?? 'project',
    graveyard: graveyardCopy.title,
    sweep: sweepCopy.title,
    wrapped: fun.wrapped.navLabel,
  }
  const title = TITLES[view.kind]

  /**
   * The list being looked at, when it is a shared oof.
   *
   * Sharing lives in the page header now rather than in the cockpit below it,
   * because who is on a list is part of what the list *is* — the same reason
   * the title says the name. On an ordinary project this is null and the
   * header is exactly what it was.
   */
  const sharedView = view.kind === 'project' && project?.is_shared ? project : null
  const sharedViewMembers = useMemo(
    () => (sharedView ? members.filter((m) => m.project_id === sharedView.id) : []),
    [members, sharedView],
  )
  const sharedViewOwner = Boolean(sharedView && scope.ownedProjectIds.has(sharedView.id))

  /** The three screens that draw themselves. No capture bar, no count, no list. */
  const ownScreen =
    view.kind === 'graveyard' || view.kind === 'sweep' || view.kind === 'wrapped'

  const lifetime = completedCount(tasks)

  const count = showLifetime
    ? lifetime
    : view.kind === 'graveyard'
      ? buried.length
      : view.kind === 'sweep'
        ? counts.dying
        : view.kind === 'project'
          ? counts.byProject.get(view.projectId) ?? 0
          : visible.length

  const countWord = showLifetime
    ? viewsCopy.countLifetime
    : view.kind === 'done'
      ? viewsCopy.countSurvived
      : view.kind === 'graveyard'
        ? viewsCopy.countBuried
        : view.kind === 'sweep'
          ? viewsCopy.countAwaiting
          : viewsCopy.countOpen

  // Past a certain pile of overdue, encouragement stops landing. Naming it is
  // kinder than pretending everything is on track.
  const avalanche =
    view.kind === 'done' ? '' : avalancheLine(overdueCount(tasks, todayIso))

  const justCleared = clearedView === viewKey(view)
  const searching = view.kind === 'done' && query.trim().length > 0

  const empty = searching
    ? viewsCopy.noMatch
    : ((justCleared ? CLEARED_STATES[view.kind] : undefined) ??
      EMPTY_STATES[view.kind])

  return (
    <div className="app" data-idling={idling || undefined} data-focus={focus || undefined}>
      {/* Above the takeover: an invitation is somebody else's doing, and a
          celebration of your own should not land on top of it. */}
      {pendingInvitation ? (
        <Invitation
          key={pendingInvitation.projectId}
          listName={pendingInvitation.listName}
          ownerName={pendingInvitation.ownerName}
          onAccept={() => {
            void markWelcomed(pendingInvitation.projectId)
            selectView({ kind: 'project', projectId: pendingInvitation.projectId })
          }}
          onDismiss={() => void markWelcomed(pendingInvitation.projectId)}
        />
      ) : null}

      {takeover ? (
        <Takeover content={takeover} onDone={() => setTakeover(null)} />
      ) : null}

      {idling ? (
        <div className="idle-drift" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      ) : null}

      <Sidebar
        view={view}
        onSelect={selectView}
        projects={projects}
        sharedProjectIds={scope.sharedProjectIds}
        ownedProjectIds={scope.ownedProjectIds}
        unseenProjectIds={unseenProjectIds}
        counts={counts}
        killsThisWeek={killsThisWeek}
        email={email}
        enteringProjectId={enteringProjectId}
        theme={theme}
        muted={muted}
        onCycleTheme={cycleTheme}
        onToggleMute={toggleMute}
        onCreateProject={createProject}
        onCreateSharedOof={createSharedOof}
        onUpdateProject={updateProject}
        onDeleteProject={deleteProject}
        onSignOut={signOut}
      />

      <main className="main">
        <div className="main-inner">
          {/* Done is the one view you cannot capture from — it is a record, not
              a place to add work. The search takes the same slot so the top of
              the page keeps its shape between views. */}
          {ownScreen ? null : view.kind === 'done' ? (
            <DoneSearch value={query} onChange={setQuery} />
          ) : (
            <Capture
              projects={projects}
              view={view}
              openTasks={tasks}
              assignable={assignable}
              resetSignal={resetCapture}
              onCreate={createTasks}
              onNudge={showNudge}
              onCelebrate={celebrate}
            />
          )}

          {nudge ? (
            <p className="nudge" data-shake={nudge.shake || undefined} role="status">
              <span>{nudge.text}</span>
              {nudge.action ? (
                <button
                  className="nudge-action"
                  onClick={() => {
                    nudge.action?.run()
                    setNudge(null)
                  }}
                >
                  {nudge.action.label}
                </button>
              ) : null}
            </p>
          ) : null}

          {view.kind === 'done' && !searching ? (
            <DoneSummary tasks={tasks} />
          ) : null}

          {error ? (
            <p className="error-note" role="alert" onClick={() => setError(null)}>
              {error}
            </p>
          ) : null}

          <header className="view-header" data-shared={sharedView ? 'true' : undefined}>
            <div className="view-headline">
              {/* Says what kind of page this is before it says which one.
                  Without it the only thing marking a shared list apart from a
                  project is the faces, and those are easy to miss. */}
              {sharedView ? (
                <span className="view-kicker">
                  <PeopleIcon />
                  {sharedCopy.kicker}
                </span>
              ) : null}

              <div className="view-title-row">
                <h1 className="view-title">{title}</h1>
                {/* `detail` is the browser's own click counter, so a triple-click
                    needs no timers of our own. */}
                {/* Wrapped is a card, not a list — there is nothing here to
                    count, and "0 open" beside it reads as a bug. */}
                {view.kind === 'wrapped' ? null : (
                  <span
                    className="view-count"
                    onClick={(e) => {
                      if (e.detail === 3) setShowLifetime(true)
                    }}
                  >
                    <span className="num">{count}</span> {countWord}
                  </span>
                )}
              </div>
            </div>

            {sharedView ? (
              <div className="view-people">
                <span
                  className="face-pile"
                  aria-label={sharedCopy.sharedWith(
                    sharedViewMembers.filter((m) => m.status === 'active').length,
                  )}
                >
                  {sharedViewMembers
                    .filter((m) => m.status === 'active' && m.user_id)
                    .map((member) => (
                      <span
                        className="share-avatar"
                        key={member.id}
                        title={people.get(member.user_id as string)?.label}
                      >
                        {people.get(member.user_id as string)?.initials ?? '?'}
                      </span>
                    ))}
                </span>

                {/* Owner only. Seeing who else is on a list you share is not a
                    privilege; changing it is. */}
                {sharedViewOwner ? (
                  <button
                    className="cockpit-share"
                    aria-expanded={inviteOpenFor === sharedView.id}
                    onClick={() =>
                      setInviteOpenFor((open) =>
                        open === sharedView.id ? null : sharedView.id,
                      )
                    }
                  >
                    <InviteIcon />
                    {sharedCopy.share}
                  </button>
                ) : null}
              </div>
            ) : null}

            {sharedView && inviteOpenFor === sharedView.id ? (
              <SharePanel
                projectName={sharedView.name}
                members={sharedViewMembers}
                people={people}
                isOwner={sharedViewOwner}
                onInvite={(address) => inviteMember(sharedView.id, address)}
                onRemove={removeMember}
                onClose={() => setInviteOpenFor(null)}
              />
            ) : null}
          </header>

          {avalanche ? <p className="avalanche">{avalanche}</p> : null}

          {/* Shown once, ever. Dismissed by reading it — there is no control,
              because it never comes back. */}
          {rotExplainer && !ownScreen ? (
            <div className="rot-explainer" role="status">
              <span className="rot-explainer-title">{rotCopy.explainerTitle}</span>
              <span className="rot-explainer-text">{rotCopy.explainer}</span>
            </div>
          ) : null}

          {(() => {
            const rowProps = {
              projects,
              todayIso,
              draggable: isManualView(view),
              expandedId,
              completing,
              enteringId,
              deletingId,
              restoringId,
              onExpand: (id: string) =>
                setExpandedId((current) => (current === id ? null : id)),
              onToggle: toggleTask,
              onUpdate: updateTask,
              onDelete: buryTask,
              onReorder: reorderTask,
              shared: {
                userId,
                people,
                membersOf,
                notesOf,
                canEdit,
                // Inside a list, saying which list it is from is noise. In
                // your own views it is the whole point of the label.
                showList: view.kind !== 'project',
                onAssign: assignTask,
                onAddNote: addNote,
                onDeleteNote: deleteNote,
              },
            }

            if (view.kind === 'graveyard') {
              return (
                <Graveyard
                  tasks={buried}
                  projects={projects}
                  onResurrect={resurrectTask}
                  onHandOff={handOffTask}
                  onDeleteForever={deleteForever}
                />
              )
            }

            if (view.kind === 'sweep') {
              // Keyed on the day so a sweep left open overnight starts again
              // rather than working through yesterday's queue.
              return (
                <Sweep
                  key={todayIso}
                  /* Dying tasks assigned to you, plus unassigned dying tasks
                     in lists you own. Nobody is asked to pass judgement on
                     work that was never handed to them. */
                  tasks={tasks.filter((t) => reachesSweep(t, scope, todayIso))}
                  projects={projects}
                  todayIso={todayIso}
                  onKeep={keepTask}
                  onReschedule={rescheduleTask}
                  onBury={buryTask}
                />
              )
            }

            if (view.kind === 'wrapped') {
              /* Your year, not the team's. Wrapped reads completed_at, which
                 records when a task was finished but not by whom, so "your
                 own actions" is taken to mean the tasks that reached your own
                 views: yours, and anything with your name on it. An
                 unassigned task in a shared list that somebody else ticked is
                 not counted for you. */
              return (
                <Wrapped
                  tasks={tasks.filter((t) => reachesPersonalViews(t, scope))}
                  projects={projects}
                  todayIso={todayIso}
                />
              )
            }

            // Where Was I?: the project page is a cockpit, not a filtered list.
            // It needs every task in the project, including done and handed
            // off, so it reads from `tasks` rather than from `visible`.
            if (view.kind === 'project' && project) {
              return (
                <ProjectCockpit
                  key={project.id}
                  project={project}
                  tasks={tasks.filter((t) => t.project_id === project.id)}
                  isOwner={scope.ownedProjectIds.has(project.id)}
                  isShared={scope.sharedProjectIds.has(project.id)}
                  query={query}
                  onQuery={setQuery}
                  onStatus={(line) => setStatusLine(project.id, line)}
                  onTakeBack={takeBackTask}
                  {...rowProps}
                />
              )
            }

            if (visible.length === 0) {
              return (
                <div className="empty">
                  {justCleared ? <Confetti /> : null}
                  <p className="empty-title">{empty.title}</p>
                  <p className="empty-hint">{empty.hint}</p>
                  <div className="empty-marks" aria-hidden="true">
                    <span />
                    <span />
                    <span />
                  </div>
                </div>
              )
            }

            /* Keyed on the view so switching remounts the rows and the stagger
               plays. Rows are keyed by task id inside a view, so this never
               fires when a single task is completed or buried. */

            // Section 6 of the brand spec groups the all view under project
            // headings. Today is driven by dates and Done is a record, so
            // both stay flat.
            return view.kind === 'all' ? (
              <TaskSections key={viewKey(view)} tasks={visible} {...rowProps} />
            ) : (
              <TaskList key={viewKey(view)} tasks={visible} {...rowProps} />
            )
          })()}
        </div>
      </main>
    </div>
  )
}
