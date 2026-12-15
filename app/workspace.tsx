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
import { isManualView, openCounts, selectBuried, selectTasks } from '@/lib/sort'
import { playKill } from '@/lib/sound'
import type { Project, Task, TaskEventType, View } from '@/lib/types'

import { Capture, type Draft, type Nudge } from './capture'
import { Confetti } from './confetti'
import { DoneSearch } from './done-search'
import { DoneSummary } from './done-summary'
import { Graveyard } from './graveyard'
import { ProjectCockpit } from './project-cockpit'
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
  initialToday,
  email,
  userId,
}: {
  initialTasks: Task[]
  initialProjects: Project[]
  /** The server's idea of today, so rot renders identically on both sides. */
  initialToday: string
  email: string
  userId: string
}) {
  const supabase = useMemo(() => createClient(), [])
  const todayIso = useToday(initialToday)

  const [tasks, setTasks] = useState<Task[]>(initialTasks)
  const [projects, setProjects] = useState<Project[]>(initialProjects)
  const [view, setView] = useState<View>({ kind: 'all' })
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

  const visible = useMemo(() => {
    const selected = selectTasks(tasks, view)
    const q = query.trim().toLowerCase()
    if (view.kind !== 'done' || !q) return selected

    // Notes are searched too — the useful detail is often there rather than in
    // a title written in two seconds.
    return selected.filter(
      (task) =>
        task.title.toLowerCase().includes(q) ||
        (task.notes ?? '').toLowerCase().includes(q),
    )
  }, [tasks, view, query])

  const counts = useMemo(() => {
    const base = openCounts(tasks)
    return {
      ...base,
      done: tasks.filter((t) => t.completed_at && !t.buried_at).length,
    }
  }, [tasks])

  /** The kill count. Counted from completed_at, the same source as Wrapped. */
  const killsThisWeek = useMemo(() => {
    const from = addDaysISO(todayIso, -6)
    return tasks.filter(
      (t) => t.completed_at && isoFromTimestamp(t.completed_at) >= from,
    ).length
  }, [tasks, todayIso])

  const buried = useMemo(() => selectBuried(tasks), [tasks])

  const project =
    view.kind === 'project'
      ? (projects.find((p) => p.id === view.projectId) ?? null)
      : null

  const selectView = useCallback((next: View) => {
    setClearedView(null)
    setQuery('')
    setView(next)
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
        if (selectTasks(after, view).length === 0) {
          setClearedView(viewKey(view))
        }

        // Emptying the entire list is the rarest thing that happens here, and
        // until now it got exactly the same treatment as clearing three tasks
        // in Today.
        if (selectTasks(after, { kind: 'all' }).length === 0) {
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
    [supabase, tasks, view, muted, showNudge, celebrate],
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

  const createProject = useCallback(
    async (name: string) => {
      // Pick the least-used colour rather than letting the column default to a
      // neutral. Otherwise every project renders identically and the dots stop
      // carrying any information.
      const color = nextColor(projects.map((p) => p.color))

      const { data, error } = await supabase
        .from('projects')
        .insert({ user_id: userId, name, color })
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
        counts={counts}
        killsThisWeek={killsThisWeek}
        email={email}
        enteringProjectId={enteringProjectId}
        theme={theme}
        muted={muted}
        onCycleTheme={cycleTheme}
        onToggleMute={toggleMute}
        onCreateProject={createProject}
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

          <header className="view-header">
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
                  tasks={tasks}
                  projects={projects}
                  todayIso={todayIso}
                  onKeep={keepTask}
                  onReschedule={rescheduleTask}
                  onBury={buryTask}
                />
              )
            }

            if (view.kind === 'wrapped') {
              return <Wrapped tasks={tasks} projects={projects} todayIso={todayIso} />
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
