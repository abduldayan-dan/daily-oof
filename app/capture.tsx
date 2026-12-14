'use client'

import { useEffect, useRef, useState } from 'react'

import { todayISO } from '@/lib/dates'
import {
  EMPTY_NAGS,
  STREAK_TARGET,
  STREAK_WINDOW_MS,
  findDuplicate,
} from '@/lib/eggs'
import type { Priority, Project, Task, View } from '@/lib/types'

export type Draft = {
  title: string
  project_id: string | null
  due_date: string | null
  priority: Priority | null
}

export type Nudge = { text: string; shake?: boolean }

/**
 * Rendered on the server too, so the first value must match on both sides. The
 * hour-aware set is swapped in after mount — reading the clock during render
 * would mismatch whenever server and browser disagree about the time.
 */
const DEFAULT_PROMPTS = ['name the dread', 'what are you avoiding?', 'go on, admit it']

function promptsForHour(hour: number): string[] {
  if (hour >= 21 || hour < 5) return ['go home', 'this can wait until tomorrow', 'still up?']
  if (hour >= 17) return ['still here?', 'one more, then?', "what's left?"]
  if (hour >= 12) return ['name the dread', "what's nagging you?", 'what are you avoiding?']
  return DEFAULT_PROMPTS
}

const PROMPT_MS = 4000

/**
 * The bar the whole app is arranged around: autofocused, never in a modal,
 * Enter alone saves. The three tags stay closed until reached for, because
 * every control on show is a decision to skip past before typing.
 */
export function Capture({
  projects,
  view,
  openTasks,
  resetSignal,
  onCreate,
  onNudge,
  onCelebrate,
}: {
  projects: Project[]
  view: View
  openTasks: Task[]
  resetSignal: number
  onCreate: (draft: Draft) => void
  /** Inline, for feedback that must not interrupt typing. */
  onNudge: (nudge: Nudge) => void
  /** Full-page, for anything discovered or earned. */
  onCelebrate: (content: { kicker?: string; title: string; subtitle?: string }) => void
}) {
  const [title, setTitle] = useState('')
  const [projectId, setProjectId] = useState<string | null>(null)
  const [dueDate, setDueDate] = useState('')
  const [priority, setPriority] = useState<Priority | ''>('')

  const [showDate, setShowDate] = useState(false)
  const [showProject, setShowProject] = useState(false)
  const [showPriority, setShowPriority] = useState(false)

  const [promptIndex, setPromptIndex] = useState(0)
  const [prompts, setPrompts] = useState<string[]>(DEFAULT_PROMPTS)
  const [thunk, setThunk] = useState(false)
  const [nagIndex, setNagIndex] = useState(0)

  const recent = useRef<number[]>([])
  const warnedFor = useRef<string | null>(null)

  useEffect(() => {
    setPrompts(promptsForHour(new Date().getHours()))
  }, [])

  useEffect(() => {
    if (title) return
    const id = setInterval(() => setPromptIndex((i) => (i + 1) % prompts.length), PROMPT_MS)
    return () => clearInterval(id)
  }, [title, prompts.length])

  useEffect(() => {
    if (resetSignal > 0) setTitle('')
  }, [resetSignal])

  // Capturing inside a view inherits that view's context but never requires
  // it. A task added from Today that then vanishes from Today is how a list
  // quietly stops being trusted.
  const effectiveProjectId =
    projectId ?? (view.kind === 'project' ? view.projectId : null)
  const effectiveDueDate = dueDate || (view.kind === 'today' ? todayISO() : null)

  function trackStreak() {
    const now = Date.now()
    recent.current = [...recent.current, now].filter((t) => now - t < STREAK_WINDOW_MS)
    if (recent.current.length >= STREAK_TARGET) {
      recent.current = []
      onCelebrate({
        kicker: 'streak',
        title: 'on a roll.',
        subtitle: `${STREAK_TARGET} captured in under ${STREAK_WINDOW_MS / 1000} seconds.`,
      })
    }
  }

  function submit() {
    const trimmed = title.trim()

    if (!trimmed) {
      setNagIndex((i) => Math.min(i + 1, EMPTY_NAGS.length))
      return
    }

    const key = trimmed.toLowerCase()

    // Warn once about an exact duplicate, then get out of the way. The text
    // stays in the field either way, so nothing is ever lost.
    if (warnedFor.current !== key && findDuplicate(openTasks, trimmed)) {
      warnedFor.current = key
      onNudge({ text: 'you already said that.' })
      return
    }
    warnedFor.current = null

    onCreate({
      title: trimmed.slice(0, 500),
      project_id: effectiveProjectId,
      due_date: effectiveDueDate,
      priority: priority || null,
    })

    // The task is still created — an easter egg that eats input is a bug.
    if (key === 'oof') {
      onCelebrate({
        kicker: 'oof',
        title: "we've all been there.",
        subtitle: 'saved it anyway.',
      })
    }

    trackStreak()

    setThunk(false)
    requestAnimationFrame(() => setThunk(true))

    // Clear the title, keep the attributes: five tasks for one project is
    // common, picking it five times is not.
    setTitle('')
    setNagIndex(0)
  }

  const placeholder =
    nagIndex > 0
      ? EMPTY_NAGS[Math.min(nagIndex, EMPTY_NAGS.length) - 1]
      : prompts[promptIndex % prompts.length]

  const anyAttrOpen = showDate || showProject || showPriority

  return (
    <div className="capture">
      <div
        className="capture-field"
        data-thunk={thunk || undefined}
        onAnimationEnd={() => setThunk(false)}
      >
        <label className="sr-only" htmlFor="capture-input">
          new task
        </label>
        <input
          id="capture-input"
          className="capture-input"
          value={title}
          autoFocus
          maxLength={500}
          placeholder={placeholder}
          onChange={(e) => {
            setTitle(e.target.value)
            if (nagIndex) setNagIndex(0)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              submit()
            }
            if (e.key === 'Escape') setTitle('')
          }}
        />

        <span className="capture-tags">
          <button
            className="tag"
            aria-pressed={showDate}
            onClick={() => setShowDate((v) => !v)}
          >
            + date
          </button>
          <button
            className="tag"
            aria-pressed={showProject}
            onClick={() => setShowProject((v) => !v)}
          >
            + project
          </button>
          <button
            className="tag"
            aria-pressed={showPriority}
            onClick={() => setShowPriority((v) => !v)}
          >
            + priority
          </button>
        </span>

        <button className="button" onClick={submit}>
          add oof
        </button>
      </div>

      {anyAttrOpen ? (
        <div className="capture-attrs">
          {showDate ? (
            <input
              className="attr-control"
              type="date"
              aria-label="Due date"
              value={effectiveDueDate ?? ''}
              onChange={(e) => setDueDate(e.target.value)}
            />
          ) : null}

          {showProject ? (
            <select
              className="attr-control"
              aria-label="Project"
              value={effectiveProjectId ?? ''}
              onChange={(e) => setProjectId(e.target.value || null)}
            >
              <option value="">no project</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          ) : null}

          {showPriority ? (
            <select
              className="attr-control"
              aria-label="Priority"
              value={priority}
              onChange={(e) => setPriority(e.target.value as Priority | '')}
            >
              <option value="">no priority</option>
              <option value="high">high</option>
              <option value="medium">medium</option>
              <option value="low">low</option>
            </select>
          ) : null}

          <button
            className="button"
            data-variant="ghost"
            onClick={() => {
              setShowDate(false)
              setShowProject(false)
              setShowPriority(false)
              setProjectId(null)
              setDueDate('')
              setPriority('')
            }}
          >
            nevermind
          </button>
        </div>
      ) : null}
    </div>
  )
}
