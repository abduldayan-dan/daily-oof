'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { createClient } from '@/lib/supabase/client'
import { nextColor } from '@/lib/colors'
import { errors } from '@/lib/copy'
import { todayISO } from '@/lib/dates'
import {
  COMBO_TARGET,
  COMBO_WINDOW_MS,
  IDLE_MS,
  MILESTONE_EVERY,
  avalancheLine,
  claimAnniversary,
  claimFirstOpenOfDay,
  completedCount,
  completionRemark,
  oldestOpenId,
  overdueCount,
  storeFocus,
  storeTheme,
  storedFocus,
  storedTheme,
  type Theme,
} from '@/lib/eggs'
import { isManualView, openCounts, selectTasks } from '@/lib/sort'
import type { Project, Task, TaskEventType, View } from '@/lib/types'

import { Capture, type Draft, type Nudge } from './capture'
import { Confetti } from './confetti'
import { DoneSearch } from './done-search'
import { DoneSummary } from './done-summary'
import { Sidebar } from './sidebar'
import { TaskList } from './task-list'
import { TaskSections } from './task-sections'
import { Takeover, type TakeoverContent } from './takeover'
import { useIdle, useKonami } from './use-eggs'

/** Keep these in step with --complete-ms and the delete animation in globals.css. */
const COMPLETE_MS = 320
const DELETE_MS = 220
const RESTORE_MS = 260
const NUDGE_MS = 2600

type EmptyCopy = { title: string; hint: string }

/** Say what to do next, never "nothing here". */
const EMPTY_STATES: Record<View['kind'], EmptyCopy> = {
  all: {
    title: 'nothing here. suspicious.',
    hint: "type it up top. we both know there's something.",
  },
  today: {
    title: "today's clear.",
    hint: 'enjoy it, or go give something a due date.',
  },
  done: {
    title: 'nothing finished yet.',
    hint: "bold strategy. let's see how it plays out.",
  },
  project: {
    title: "this one's empty.",
    hint: 'add something before anyone notices.',
  },
}

/**
 * Shown only when you emptied the view yourself, just now. Arriving at an empty
 * list is not an achievement; clearing one is.
 */
const CLEARED_STATES: Partial<Record<View['kind'], EmptyCopy>> = {
  all: {
    title: 'zero oofs. remarkable.',
    hint: 'nothing left on the list. this is as good as it gets.',
  },
  today: {
    title: 'today is beaten.',
    hint: 'genuinely, go outside.',
  },
  project: {
    title: 'project cleared.',
    hint: 'someone has been suspiciously productive.',
  },
}

/** Gap between neighbours when seeding or appending. */
const POSITION_STEP = 1000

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
  email,
  userId,
}: {
  initialTasks: Task[]
  initialProjects: Project[]
  email: string
  userId: string
}) {
  const supabase = useMemo(() => createClient(), [])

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
    if (last && last.text === next.text && now - last.at < 10_000) return
    lastNudge.current = { text: next.text, at: now }
    setNudge(next)
  }, [])

  useEffect(() => {
    if (!nudge) return
    const id = setTimeout(() => setNudge(null), NUDGE_MS)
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
  }, [])

  // 'system' leaves the attribute off so prefers-color-scheme decides.
  useEffect(() => {
    const root = document.documentElement
    if (theme === 'system') delete root.dataset.theme
    else root.dataset.theme = theme
  }, [theme])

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
          kicker: 'easter egg',
          title: next ? 'focus mode.' : 'everything back.',
          subtitle: next
            ? 'just you and the oofs. do it again to bring the sidebar back.'
            : 'the sidebar returns.',
        })
        return next
      })
      // The sequence ends in "b a", which lands in the autofocused capture box.
      setResetCapture((n) => n + 1)
    }, [celebrate]),
  )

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
        kicker: 'anniversary',
        title: years === 1 ? 'one year of oofs.' : `${years} years of oofs.`,
        subtitle: `${initialTasks.filter((t) => t.completed_at).length} finished so far.`,
        ms: 3600,
        tone: 'burst',
      })
      return
    }
    if (claimFirstOpenOfDay()) {
      queueTakeover({
        kicker: 'good morning',
        title: new Date().toLocaleDateString(undefined, {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
        }),
        subtitle: 'a fresh set of oofs.',
        ms: 2800,
      })
    }
  }, [initialTasks, queueTakeover])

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
    return { ...base, done: tasks.filter((t) => t.completed_at).length }
  }, [tasks])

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
   * Only 'created' is written here. Completions are counted from
   * tasks.completed_at instead, because a task toggled done, undone and done
   * again would log two of them and quietly inflate the count.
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
            kicker: 'all clear',
            title: 'nothing left.',
            subtitle: 'the whole list. gone.',
          })
        }

        const finished = completedCount(after)
        if (finished > 0 && finished % MILESTONE_EVERY === 0) {
          celebrate({
            kicker: 'milestone',
            title: `${finished} oofs survived.`,
            subtitle: 'that is a lot of things you did not want to do.',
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
              kicker: 'combo',
              title: `${combo.current.length} in a row.`,
              subtitle: 'somebody is on a tear.',
            })
          } else {
            const remark = completionRemark(task, oldestOpenId(tasks))
            if (remark?.big) {
              celebrate({
                kicker: 'finally',
                title: remark.text,
                subtitle: 'the oldest thing on your list. gone.',
              })
            } else if (remark) {
              showNudge({ text: remark.text })
            }
          }
        }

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
        showNudge({ text: 'changed your mind?' })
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
    [supabase, tasks, view, queueTakeover, showNudge, celebrate],
  )

  /** Resolves true when the write landed, so the row can confirm it visibly. */
  const updateTask = useCallback(
    async (id: string, patch: Partial<Task>): Promise<boolean> => {
      const before = tasks.find((t) => t.id === id)
      if (!before) return false

      setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)))

      const { error } = await supabase.from('tasks').update(patch).eq('id', id)
      if (error) {
        setTasks((prev) => prev.map((t) => (t.id === id ? before : t)))
        setError(`Could not save that change — ${error.message}`)
        return false
      }
      return true
    },
    [supabase, tasks],
  )

  const deleteTask = useCallback(
    async (id: string) => {
      const before = tasks

      // Start the write and the collapse together, so the animation is spent on
      // feedback rather than added on top of the round trip.
      const write = supabase.from('tasks').delete().eq('id', id)

      setDeletingId(id)
      await new Promise((resolve) => setTimeout(resolve, DELETE_MS))
      setDeletingId(null)
      setTasks((prev) => prev.filter((t) => t.id !== id))

      const { error } = await write
      if (error) {
        setTasks(before)
        setError(`Could not delete that task — ${error.message}`)
      }
    },
    [supabase, tasks],
  )

  /**
   * Drops a task into a new slot. `toIndex` indexes the visible list with the
   * dragged row already removed, which is the only indexing that stays correct
   * whether it moved up or down.
   */
  const reorderTask = useCallback(
    async (id: string, toIndex: number, siblings: Task[]) => {
      const ordered = siblings.filter((t) => t.id !== id)
      const prev = ordered[toIndex - 1]?.position ?? null
      const next = ordered[toIndex]?.position ?? null

      // Halving the gap forever eventually runs out of float. Dropping onto the
      // same seam ~50 times gets here; spacing the whole view out again costs
      // one write per row, and only then.
      if (prev != null && next != null && Math.abs(next - prev) < 1e-6) {
        const spaced = siblings.map((task, index) => ({
          ...task,
          position: (index + 1) * POSITION_STEP,
        }))
        setTasks((all) =>
          all.map((t) => spaced.find((sp) => sp.id === t.id) ?? t),
        )
        await Promise.all(
          spaced.map((t) =>
            supabase
              .from('tasks')
              .update({ position: t.position })
              .eq('id', t.id),
          ),
        )
        showNudge({ text: 'tidied up the ordering. try that again.' })
        return
      }

      const position = positionBetween(prev, next)
      const before = tasks.find((t) => t.id === id)?.position ?? null

      setTasks((all) =>
        all.map((t) => (t.id === id ? { ...t, position } : t)),
      )

      const { error } = await supabase
        .from('tasks')
        .update({ position })
        .eq('id', id)

      if (error) {
        setTasks((all) =>
          all.map((t) => (t.id === id ? { ...t, position: before } : t)),
        )
        setError(`Could not move that task - ${error.message}`)
      }
    },
    [supabase, tasks, showNudge],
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
    queueTakeover({ kicker: 'signing out', title: 'see you tomorrow.', ms: 1800 })
    await supabase.auth.signOut()
    setTimeout(() => {
      window.location.href = '/login'
    }, 1600)
  }, [supabase, queueTakeover])

  // Lowercase throughout: UI copy is lowercase by design, not by oversight.
  const title =
    view.kind === 'project'
      ? (projects.find((p) => p.id === view.projectId)?.name ?? 'project')
      : view.kind === 'all'
        ? 'all'
        : view.kind === 'today'
          ? 'today'
          : 'done'

  const lifetime = completedCount(tasks)

  const count = showLifetime ? lifetime : visible.length
  const countWord = showLifetime
    ? 'finished, all time'
    : view.kind === 'done'
      ? 'survived'
      : 'open'

  // Past a certain pile of overdue, encouragement stops landing. Naming it is
  // kinder than pretending everything is on track.
  const avalanche =
    view.kind === 'done' ? '' : avalancheLine(overdueCount(tasks, todayISO()))

  const justCleared = clearedView === viewKey(view)
  const searching = view.kind === 'done' && query.trim().length > 0

  const empty = searching
    ? {
        title: 'nothing matches that.',
        hint: 'try a shorter word, or clear the search.',
      }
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
        email={email}
        enteringProjectId={enteringProjectId}
        theme={theme}
        onCycleTheme={cycleTheme}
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
          {view.kind === 'done' ? (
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
              {nudge.text}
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
            <span
              className="view-count"
              onClick={(e) => {
                if (e.detail === 3) setShowLifetime(true)
              }}
            >
              <span className="num">{count}</span> {countWord}
            </span>
          </header>

          {avalanche ? <p className="avalanche">{avalanche}</p> : null}

          {visible.length === 0 ? (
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
          ) : (
            /* Keyed on the view so switching remounts the rows and the stagger
               plays. Rows are keyed by task id inside a view, so this never
               fires when a single task is completed or deleted. */
            (() => {
              const rowProps = {
                projects,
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
                onDelete: deleteTask,
                onReorder: reorderTask,
              }

              // Section 6 of the brand spec groups the all view under project
              // headings. Today is driven by dates and Done is a record, so
              // both stay flat.
              return view.kind === 'all' ? (
                <TaskSections
                  key={viewKey(view)}
                  tasks={visible}
                  {...rowProps}
                />
              ) : (
                <TaskList key={viewKey(view)} tasks={visible} {...rowProps} />
              )
            })()
          )}
        </div>
      </main>
    </div>
  )
}
