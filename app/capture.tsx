'use client'

import { useEffect, useMemo, useRef, useState } from 'react'

import { capture as copy, shared as sharedCopy } from '@/lib/copy'
import { todayISO } from '@/lib/dates'
import { STREAK_TARGET, STREAK_WINDOW_MS, findDuplicate } from '@/lib/eggs'
import {
  isProjectHeader,
  parseCapture,
  splitPastedList,
  type Assignable,
} from '@/lib/parse'
import type { Project, Task, View } from '@/lib/types'

export type Draft = {
  title: string
  project_id: string | null
  /** A project that does not exist yet. Created once, before the tasks. */
  new_project_name: string | null
  due_date: string | null
  priority: boolean
  /** Who it is for, from @name. Null unless it lands in a shared list. */
  assignee_id: string | null
}

export type Nudge = {
  text: string
  shake?: boolean
  /** How long to hold it. Longer when there is something to click. */
  ms?: number
  /** An undo, usually. The only interactive thing a nudge may carry. */
  action?: { label: string; run: () => void }
}

const PROMPT_MS = 4000

function promptsForHour(hour: number): string[] {
  if (hour >= 21 || hour < 5) return [...copy.promptsNight]
  if (hour >= 17) return [...copy.promptsEvening]
  if (hour >= 12) return [...copy.promptsAfternoon]
  return [...copy.promptsDefault]
}

/**
 * The bar the whole app is arranged around: autofocused, never in a modal,
 * Enter alone saves.
 *
 * What you type is parsed on every keystroke and the guesses appear as chips
 * before anything is written. The chips are the confirmation step — including
 * for a #project that does not exist yet, which is why the new-project chip
 * says so rather than looking like any other. Clicking any chip puts its words
 * back in the title, so a wrong guess costs one click and never eats input.
 */
export function Capture({
  projects,
  view,
  openTasks,
  assignable,
  resetSignal,
  onCreate,
  onNudge,
  onCelebrate,
}: {
  projects: Project[]
  view: View
  openTasks: Task[]
  /** Everyone a task can be handed to, per list. Drives @name. */
  assignable: readonly Assignable[]
  resetSignal: number
  /** An array because pasting a list is one confirm for many tasks. */
  onCreate: (drafts: Draft[]) => void
  /** Inline, for feedback that must not interrupt typing. */
  onNudge: (nudge: Nudge) => void
  /** Full-page, for anything discovered or earned. */
  onCelebrate: (content: { kicker?: string; title: string; subtitle?: string }) => void
}) {
  const [raw, setRaw] = useState('')
  const [manualProjectId, setManualProjectId] = useState<string | null>(null)
  const [manualDate, setManualDate] = useState('')
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set())

  const [showDate, setShowDate] = useState(false)
  const [showProject, setShowProject] = useState(false)

  /** Lines held back from a pasted list, waiting on one confirm. */
  const [pending, setPending] = useState<string[] | null>(null)

  const [promptIndex, setPromptIndex] = useState(0)
  const [prompts, setPrompts] = useState<string[]>([...copy.promptsDefault])
  const [thunk, setThunk] = useState(false)
  const [nagIndex, setNagIndex] = useState(0)
  const [focused, setFocused] = useState(false)

  const inputRef = useRef<HTMLInputElement>(null)
  const recent = useRef<number[]>([])
  const warnedFor = useRef<string | null>(null)

  const today = todayISO()

  useEffect(() => {
    setPrompts(promptsForHour(new Date().getHours()))
  }, [])

  useEffect(() => {
    if (raw) return
    const id = setInterval(() => setPromptIndex((i) => (i + 1) % prompts.length), PROMPT_MS)
    return () => clearInterval(id)
  }, [raw, prompts.length])

  useEffect(() => {
    if (resetSignal > 0) setRaw('')
  }, [resetSignal])

  /**
   * "N" from anywhere lands here, Esc leaves. Listening on the window rather
   * than the field is the whole point — the field already has focus when the
   * page loads, so a shortcut bound to it would only ever fire when it was not
   * needed. Guarded against every place a literal "n" is wanted instead.
   */
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'n' && event.key !== 'N') return
      if (event.metaKey || event.ctrlKey || event.altKey) return

      const target = event.target as HTMLElement | null
      if (
        target &&
        (target.isContentEditable ||
          /^(input|textarea|select)$/i.test(target.tagName))
      ) {
        return
      }

      event.preventDefault()
      inputRef.current?.focus()
    }

    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Declared before `parsed` because the parse needs to know which list the
  // task lands in before it can resolve a name against that list's members.
  const inheritedProjectId =
    view.kind === 'project' ? view.projectId : null

  /**
   * Capturing inside a shared oof.
   *
   * The bar already adds to the list you are standing in — that is what
   * inheritedProjectId does, and it is not new. What changes is what the bar
   * offers: choosing a project is beside the point here, and handing the task
   * to somebody is the thing you are most likely to want next.
   */
  const inSharedList = Boolean(
    inheritedProjectId &&
      projects.find((p) => p.id === inheritedProjectId)?.is_shared,
  )

  const parsed = useMemo(
    () =>
      parseCapture(
        raw,
        projects,
        today,
        dismissed,
        assignable,
        manualProjectId ?? inheritedProjectId,
      ),
    [raw, projects, today, dismissed, assignable, manualProjectId, inheritedProjectId],
  )

  // Capturing inside a view inherits that view's context but never requires
  // it. A task added from Today that then vanishes from Today is how a list
  // quietly stops being trusted. Anything typed outranks anything inherited.
  const viewProjectId = inheritedProjectId
  const viewDueDate = view.kind === 'today' ? today : null

  const effectiveProjectId =
    parsed.projectId ?? (parsed.newProjectName ? null : manualProjectId ?? viewProjectId)
  // manualDate is '' when untouched, which is not nullish, so ?? would stop
  // there and the Today default would never apply.
  const effectiveDueDate = parsed.dueDate ?? (manualDate || viewDueDate)



  /**
   * A pasted list, resolved against the brief's rule that a #project on the
   * first line applies to all of them — whether that line is a header standing
   * on its own or the first task carrying the tag.
   */
  const pendingDrafts: Draft[] = useMemo(() => {
    if (!pending) return []

    let lines = pending
    let sharedProjectId: string | null = null
    let sharedNewProject: string | null = null

    const first = parseCapture(lines[0], projects, today)
    if (first.projectId || first.newProjectName) {
      sharedProjectId = first.projectId
      sharedNewProject = first.newProjectName
      if (isProjectHeader(lines[0], projects)) lines = lines.slice(1)
    }

    return lines
      .map((line) => {
        const item = parseCapture(
          line,
          projects,
          today,
          undefined,
          assignable,
          viewProjectId,
        )
        const hasOwnProject = Boolean(item.projectId || item.newProjectName)

        return {
          title: item.title.slice(0, 500),
          project_id: hasOwnProject
            ? item.projectId
            : sharedProjectId ?? viewProjectId,
          new_project_name: hasOwnProject ? item.newProjectName : sharedNewProject,
          due_date: item.dueDate ?? viewDueDate,
          priority: item.priority,
          assignee_id: item.assigneeId,
        }
      })
      .filter((draft) => draft.title.length > 0)
  }, [pending, projects, today, viewProjectId, viewDueDate, assignable])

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

  function clearAfterSave() {
    setThunk(false)
    requestAnimationFrame(() => setThunk(true))
    // Clear what was typed, keep the attributes: five tasks for one project is
    // common, picking it five times is not.
    setRaw('')
    setDismissed(new Set())
    setNagIndex(0)
  }

  function submit() {
    const title = parsed.title.trim()

    if (!title) {
      // Something was typed, but all of it was tags. Saying so beats the
      // escalating nag, which would read as though the field were empty.
      if (raw.trim()) onNudge({ text: copy.allTagsNoTitle })
      else setNagIndex((i) => Math.min(i + 1, copy.emptyNags.length))
      return
    }

    const key = title.toLowerCase()

    // Warn once about an exact duplicate, then get out of the way. The text
    // stays in the field either way, so nothing is ever lost.
    if (warnedFor.current !== key && findDuplicate(openTasks, title)) {
      warnedFor.current = key
      onNudge({ text: copy.duplicate })
      return
    }
    warnedFor.current = null

    onCreate([
      {
        title: title.slice(0, 500),
        project_id: effectiveProjectId,
        new_project_name: parsed.newProjectName,
        due_date: effectiveDueDate,
        priority: parsed.priority,
        assignee_id: parsed.assigneeId,
      },
    ])

    // The task is still created — an easter egg that eats input is a bug.
    if (key === 'oof') {
      onCelebrate({
        kicker: 'oof',
        title: "we've all been there.",
        subtitle: 'saved it anyway.',
      })
    }

    trackStreak()
    clearAfterSave()
  }

  function confirmList() {
    if (pendingDrafts.length === 0) {
      setPending(null)
      return
    }
    onCreate(pendingDrafts)
    setPending(null)
    clearAfterSave()
  }

  const placeholder =
    nagIndex > 0
      ? copy.emptyNags[Math.min(nagIndex, copy.emptyNags.length) - 1]
      : inSharedList
        ? sharedCopy.capturePlaceholder
        : prompts[promptIndex % prompts.length]

  const anyAttrOpen = showDate || showProject
  const sharedProjectLabel =
    pendingDrafts[0]?.new_project_name ??
    projects.find((p) => p.id === pendingDrafts[0]?.project_id)?.name ??
    null
  const listSharesAProject =
    sharedProjectLabel !== null &&
    pendingDrafts.length > 1 &&
    pendingDrafts.every(
      (d) =>
        d.project_id === pendingDrafts[0].project_id &&
        d.new_project_name === pendingDrafts[0].new_project_name,
    )

  return (
    <div className="capture">
      <div
        className="capture-field"
        data-thunk={thunk || undefined}
        onAnimationEnd={() => setThunk(false)}
      >
        <label className="sr-only" htmlFor="capture-input">
          {copy.srLabel}
        </label>
        <input
          id="capture-input"
          className="capture-input"
          ref={inputRef}
          value={raw}
          autoFocus
          maxLength={500}
          placeholder={placeholder}
          autoComplete="off"
          spellCheck
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(e) => {
            setRaw(e.target.value)
            if (nagIndex) setNagIndex(0)
            // Emptying the field is a fresh start. Without this, dismissing a
            // chip would go on suppressing that word in the next task too, and
            // the chip that failed to appear would have no visible cause.
            if (e.target.value === '') setDismissed(new Set())
          }}
          onPaste={(e) => {
            const text = e.clipboardData.getData('text')
            const lines = splitPastedList(text)
            // One line is somebody pasting a title. Interrupting that with a
            // confirmation would be worse than useless.
            if (!lines) return
            e.preventDefault()
            setPending(lines)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              if (pending) confirmList()
              else submit()
            }
            if (e.key === 'Escape') {
              if (pending) setPending(null)
              else e.currentTarget.blur()
            }
          }}
        />

        {!focused && !raw ? (
          <kbd className="capture-kbd" aria-hidden="true">
            {copy.shortcutHint}
          </kbd>
        ) : null}

        <span className="capture-tags">
          <button
            className="tag"
            type="button"
            aria-pressed={showDate}
            onClick={() => setShowDate((v) => !v)}
          >
            + date
          </button>
          {/* In a shared oof the list is already decided, so the project
              control is replaced rather than joined: two ways to move a task
              somewhere else, on a page that is somewhere else, is clutter.
              This one types the character the parser is watching for and
              leaves the caret after it. */}
          {inSharedList ? (
            <button
              className="tag"
              type="button"
              onClick={() => {
                const input = inputRef.current
                if (!input) return
                const needsSpace = raw.length > 0 && !raw.endsWith(' ')
                setRaw(`${raw}${needsSpace ? ' ' : ''}@`)
                input.focus()
              }}
            >
              {sharedCopy.captureAssign}
            </button>
          ) : (
            <button
              className="tag"
              type="button"
              aria-pressed={showProject}
              onClick={() => setShowProject((v) => !v)}
            >
              + project
            </button>
          )}
        </span>

        <button className="button" type="button" onClick={submit}>
          {copy.submit}
        </button>
      </div>

      {/* What the parser took, before any of it is saved. */}
      {parsed.tokens.length > 0 && !pending ? (
        <div className="chips" role="group" aria-label="detected in what you typed">
          {parsed.tokens.map((token) => (
            <button
              key={`${token.kind}-${token.start}`}
              className="chip"
              type="button"
              data-kind={token.kind}
              data-new={token.isNewProject || undefined}
              title={copy.tagDismissHint}
              onClick={() =>
                setDismissed((prev) => {
                  const next = new Set(prev)
                  next.add(`${token.kind}:${token.text.trim().toLowerCase()}`)
                  return next
                })
              }
            >
              {token.isNewProject ? copy.newProjectTag(token.label) : token.label}
            </button>
          ))}
        </div>
      ) : null}

      {/* A pasted list, waiting on one confirm. */}
      {pending ? (
        <div className="list-preview">
          <p className="list-preview-heading">
            {copy.listHeading(pendingDrafts.length)}
            {listSharesAProject ? (
              <span className="list-preview-note">
                {copy.listProjectNote(sharedProjectLabel!)}
              </span>
            ) : null}
          </p>

          <ol className="list-preview-items">
            {pendingDrafts.map((draft, i) => (
              <li key={i}>{draft.title}</li>
            ))}
          </ol>

          <div className="list-preview-actions">
            <button className="button" type="button" onClick={confirmList}>
              {copy.listConfirm(pendingDrafts.length)}
            </button>
            <button
              className="button"
              type="button"
              data-variant="ghost"
              onClick={() => setPending(null)}
            >
              {copy.listCancel}
            </button>
          </div>
        </div>
      ) : null}

      {anyAttrOpen ? (
        <div className="capture-attrs">
          {showDate ? (
            <input
              className="attr-control"
              type="date"
              aria-label="Due date"
              value={effectiveDueDate ?? ''}
              onChange={(e) => setManualDate(e.target.value)}
            />
          ) : null}

          {showProject ? (
            <select
              className="attr-control"
              aria-label="Project"
              value={effectiveProjectId ?? ''}
              onChange={(e) => setManualProjectId(e.target.value || null)}
            >
              <option value="">{copy.noProject}</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          ) : null}

          <button
            className="button"
            type="button"
            data-variant="ghost"
            onClick={() => {
              setShowDate(false)
              setShowProject(false)
              setManualProjectId(null)
              setManualDate('')
            }}
          >
            nevermind
          </button>
        </div>
      ) : null}
    </div>
  )
}
