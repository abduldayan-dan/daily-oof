'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import { normaliseColor } from '@/lib/colors'
import {
  capture as captureCopy,
  rot as rotCopy,
  shared as sharedCopy,
} from '@/lib/copy'
import { formatCompleted, formatDue, isOverdue } from '@/lib/dates'
import { roastFor, rotOf } from '@/lib/rot'
import type { Project, Task, TaskNote } from '@/lib/types'

import { PeopleIcon } from './share-panel'

/** Keep in step with the save-flash animation in globals.css. */
const SAVE_FLASH_MS = 900

/** How long "copied" stays up before the icon comes back. */
const COPIED_MS = 1500

/**
 * Everything a row needs to know about sharing, in one prop.
 *
 * Bundled rather than threaded as nine separate props because it passes
 * through two list components untouched, and nine names repeated three times
 * is how a signature stops being readable.
 */
export type SharedRow = {
  userId: string
  people: Map<string, { handle: string; label: string; initials: string }>
  /** Active members of a list, for the assignee picker. */
  membersOf: (projectId: string | null) => { userId: string; label: string }[]
  notesOf: (taskId: string) => TaskNote[]
  /** False when somebody else wrote it in a list you are only a member of. */
  canEdit: (task: Task) => boolean
  /** Whether to say which list a task came from. True outside the list itself. */
  showList: boolean
  onAssign: (taskId: string, assigneeId: string | null) => void
  onAddNote: (taskId: string, body: string) => void
  onDeleteNote: (noteId: string) => void
}

export function TaskRow({
  task,
  projects,
  todayIso,
  expanded,
  completing,
  entering,
  deleting,
  restoring,
  draggable,
  dragging,
  dragOffsetY,
  registerRow,
  onHandleDown,
  onHandleMove,
  onHandleUp,
  onExpand,
  onToggle,
  onUpdate,
  onDelete,
  shared,
}: {
  task: Task
  projects: Project[]
  todayIso: string
  expanded: boolean
  completing: boolean
  entering: boolean
  deleting: boolean
  restoring: boolean
  draggable: boolean
  dragging: boolean
  dragOffsetY: number
  registerRow: (id: string, el: HTMLElement | null) => void
  onHandleDown: (id: string, event: React.PointerEvent) => void
  onHandleMove: (event: React.PointerEvent) => void
  onHandleUp: (event: React.PointerEvent) => void
  onExpand: () => void
  onToggle: () => void
  onUpdate: (patch: Partial<Task>) => Promise<boolean>
  onDelete: () => void
  shared: SharedRow
}) {
  const [notes, setNotes] = useState(task.notes ?? '')
  const [draft, setDraft] = useState('')
  const [title, setTitle] = useState(task.title)
  const [saved, setSaved] = useState<'title' | 'notes' | null>(null)
  const rowRef = useRef<HTMLDivElement>(null)

  // The delete animation collapses from the row's real height. Measured here
  // because a guessed max-height makes the first half of the collapse look like
  // nothing is happening on short rows.
  useLayoutEffect(() => {
    if (!deleting || !rowRef.current) return
    rowRef.current.style.setProperty(
      '--row-height',
      `${rowRef.current.offsetHeight}px`,
    )
  }, [deleting])

  useEffect(() => {
    if (!saved) return
    const id = setTimeout(() => setSaved(null), SAVE_FLASH_MS)
    return () => clearTimeout(id)
  }, [saved])

  /** Confirm the write landed. A failed save used to look exactly like a good one. */
  async function commit(field: 'title' | 'notes', patch: Partial<Task>) {
    const ok = await onUpdate(patch)
    if (ok) setSaved(field)
  }

  // Re-sync when the row is reused for different data, or when an optimistic
  // insert is swapped for the saved row.
  useEffect(() => {
    setNotes(task.notes ?? '')
    setTitle(task.title)
  }, [task.id, task.notes, task.title])

  const project = projects.find((p) => p.id === task.project_id)
  const listMembers = shared.membersOf(task.project_id)
  const thread = shared.notesOf(task.id)

  /**
   * The notes box grows with what is in it.
   *
   * A fixed box with its own scrollbar hides the end of what you are writing
   * behind a second scroll nobody asked for, inside a page that already
   * scrolls. Height is set from scrollHeight on every change, and — the part
   * that is easy to forget — once when the row opens, so a task that already
   * has long notes opens at the right size rather than snapping to it.
   *
   * 'auto' first: scrollHeight never shrinks below the height already set, so
   * without the reset the box could only ever grow.
   */
  const notesRef = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const box = notesRef.current
    if (!box) return
    box.style.height = 'auto'

    // scrollHeight measures content and padding but not the border, while the
    // height being set includes it under border-box. Assigning one to the
    // other loses the border's worth of the last line — two pixels, enough to
    // shave the descenders and leave a scrollbar that should not exist.
    const style = getComputedStyle(box)
    const borders =
      style.boxSizing === 'border-box'
        ? parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth)
        : 0

    box.style.height = `${box.scrollHeight + borders}px`
  }, [notes, expanded])

  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), COPIED_MS)
    return () => clearTimeout(timer)
  }, [copied])

  /**
   * Copy, by whichever route this browser allows.
   *
   * The Clipboard API is the right one and is tried first. It is also refused
   * more often than you would think — an embedded webview, a permissions
   * policy, an older Safari — and a button that silently does nothing is
   * worse than no button. So there is a fallback, and "copied" is shown only
   * when one of the two actually reported success: the point of the label is
   * that you can stop checking, which makes a false one the one unforgivable
   * outcome here.
   */
  async function copyNotes() {
    try {
      await navigator.clipboard.writeText(notes)
      setCopied(true)
      return
    } catch {
      // Fall through.
    }

    // A detached textarea rather than the real one: selecting the real one
    // would move the caret and scroll the page to it.
    try {
      const carrier = document.createElement('textarea')
      carrier.value = notes
      carrier.setAttribute('readonly', '')
      carrier.style.position = 'fixed'
      carrier.style.top = '0'
      carrier.style.opacity = '0'
      document.body.appendChild(carrier)
      carrier.select()
      const ok = document.execCommand('copy')
      document.body.removeChild(carrier)
      if (ok) setCopied(true)
    } catch {
      // Nothing worked. Leave the icon alone and say nothing.
    }
  }
  /** A row in a shared oof says more about itself than a row in your own list. */
  const inSharedList = Boolean(project?.is_shared)
  /**
   * May you change its words, date or project?
   *
   * On a shared list a member may tick anybody's task and say anything in its
   * thread, but may only edit one they wrote. The database enforces that with
   * a trigger; this is so the row does not offer a field whose save would be
   * refused, which would read as the app being broken rather than as a rule.
   */
  const mayEdit = shared.canEdit(task)
  const overdue = isOverdue(task.due_date, task.completed_at)
  const done = Boolean(task.completed_at)

  // Fresh tasks carry no rot attribute at all, so the common row stays exactly
  // as it was and the CSS has nothing to undo.
  const { days: rotDays, stage } = rotOf(task, todayIso)
  const roast = stage === 'fresh' || stage === 'stale' ? null : roastFor(task, stage, rotDays)

  function commitTitle() {
    const trimmed = title.trim()
    if (!trimmed) {
      setTitle(task.title) // Empty titles violate the schema check constraint.
      return
    }
    if (trimmed !== task.title) commit('title', { title: trimmed.slice(0, 500) })
  }

  return (
    <div
      ref={(el) => {
        rowRef.current = el
        registerRow(task.id, el)
      }}
      className="task-row"
      data-priority={task.priority || undefined}
      data-rot={stage === 'fresh' ? undefined : stage}
      data-done={done}
      data-completing={completing}
      data-entering={entering}
      data-deleting={deleting}
      data-restoring={restoring}
      data-dragging={dragging || undefined}
      data-draggable={draggable || undefined}
      style={
        dragging
          ? ({
              // Nudged right as well as down: the drop line sits at the seam
              // the row is hovering over, and a row sitting flush on top of it
              // hides the one thing telling you where it lands.
              transform: `translate(10px, ${dragOffsetY}px)`,
            } as React.CSSProperties)
          : undefined
      }
      onClick={onExpand}
    >
      {draggable ? (
        <button
          className="drag-handle"
          aria-label={`Reorder "${task.title}"`}
          onPointerDown={(e) => onHandleDown(task.id, e)}
          onPointerMove={onHandleMove}
          onPointerUp={onHandleUp}
          onPointerCancel={onHandleUp}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Squares, not the usual rounded grip dots — nothing else in this
              app has a radius. */}
          <svg width="8" height="14" viewBox="0 0 8 14" aria-hidden="true">
            {[1, 6, 11].map((y) => (
              <g key={y} fill="currentColor">
                <rect x="0" y={y} width="2.4" height="2.4" />
                <rect x="5" y={y} width="2.4" height="2.4" />
              </g>
            ))}
          </svg>
        </button>
      ) : null}

      <button
        className="task-checkbox"
        data-checked={done}
        aria-label={done ? `Mark "${task.title}" as not done` : `Complete "${task.title}"`}
        onClick={(e) => {
          e.stopPropagation()
          onToggle()
        }}
      >
        <svg width="10" height="10" viewBox="0 0 12 12" aria-hidden="true">
          <path
            d="M2.5 6.2 4.8 8.5 9.5 3.8"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      <div className="task-body">
        {expanded && mayEdit ? (
          <input
            className="capture-input task-title"
            data-saved={saved === 'title' ? 'true' : undefined}
            value={title}
            maxLength={500}
            aria-label="Task title"
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={commitTitle}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
              if (e.key === 'Escape') setTitle(task.title)
            }}
          />
        ) : (
          <p className="task-title">{task.title}</p>
        )}

        <div className="task-meta">
          {/* Named once, and only where it tells you something. This used to
              render beside a second "from {list}" chip carrying the identical
              name, so every row in a project said its project twice — and on
              the project's own page it was saying it a third time, under a
              heading that already said it. Outside the list it is the useful
              part of the row, so there it stays. */}
          {project && shared.showList ? (
            <span className="task-meta-item">
              {inSharedList ? (
                <PeopleIcon />
              ) : (
                <span
                  className="project-dot"
                  data-color={normaliseColor(project.color)}
                />
              )}
              {project.name}
            </span>
          ) : null}

          {task.due_date && !done ? (
            <span className="task-meta-item task-due" data-overdue={overdue}>
              {formatDue(task.due_date)}
            </span>
          ) : null}

          {/* How long it has been left alone. Replaces the old "been here a
              while", which guessed from the due date; this counts the thing
              the brief actually cares about. */}
          {/* On a shared list, always: how long a thing has sat there is the
              first question somebody else's task raises, and "fresh" is an
              answer worth giving. Elsewhere it stays quiet until it rots. */}
          {stage !== 'fresh' || (inSharedList && rotDays >= 1) ? (
            <span
              className="task-meta-item task-age num"
              title={`untouched for ${rotDays} days`}
            >
              {rotCopy.age(rotDays)}
            </span>
          ) : null}

          {done && task.completed_at ? (
            <span className="task-meta-item">
              done {formatCompleted(task.completed_at)}
            </span>
          ) : null}

          {task.notes && !expanded ? (
            <span className="task-meta-item" title={task.notes}>
              notes
            </span>
          ) : null}

          {/* On a shared list, the thread count is a fact about the task and
              is always worth a word — "no notes" is information when somebody
              else might have said something. Elsewhere it stays quiet. */}
          {inSharedList ? (
            <span className="task-meta-item">
              {sharedCopy.notesCount(thread.length)}
            </span>
          ) : thread.length > 0 && !expanded ? (
            <span className="task-meta-item">{sharedCopy.notesOpen(thread.length)}</span>
          ) : null}

          {/* Who wrote it. The point of a shared list is that this is not
              always you, and on your own lists it always is — so it is shown
              on one and not the other. */}
          {inSharedList ? (
            <span className="task-meta-item">
              {task.created_by === shared.userId
                ? sharedCopy.addedByYou
                : sharedCopy.addedBy(
                    (task.created_by
                      ? shared.people.get(task.created_by)?.label
                      : null) ?? sharedCopy.assignUnknown,
                  )}
            </span>
          ) : null}
        </div>

        {/* Shown on hover or focus while rotting, always once dying. Rendered
            either way so it is in the accessibility tree rather than appearing
            only to a mouse. */}
        {roast ? <p className="task-roast">{roast}</p> : null}
      </div>

      {/* Whose it is, set apart from the meta line rather than buried in it.
          On a shared list this is the single most consequential thing a row
          says — it is the difference between "somebody should" and "I should"
          — and it earns its own place at the end of the row. */}
      {task.assignee_id ? (
        <span className="task-assignee" data-mine={task.assignee_id === shared.userId ? 'true' : undefined}>
          {task.assignee_id === shared.userId
            ? sharedCopy.assignedToYou
            : `@${
                shared.people.get(task.assignee_id)?.handle ??
                sharedCopy.assignUnknown
              }`}
        </span>
      ) : null}

      <div className="task-actions">
        {/* Clicking the row already expands it, but nothing said so. An explicit
            pencil is what makes editing discoverable. */}
        {expanded ? null : (
          <button
            className="icon-button"
            aria-label={`Edit "${task.title}"`}
            onClick={(e) => {
              e.stopPropagation()
              onExpand()
            }}
          >
            <svg width="13" height="13" viewBox="0 0 14 14" aria-hidden="true">
              <path
                d="M9.4 2.3l2.3 2.3-7 7-2.9.6.6-2.9 7-7z"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.3"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        )}

        {/* Burying is an edit: a member cannot bury somebody else's task, so
            the button is not there to press. */}
        <button
          className="icon-button"
          data-danger="true"
          hidden={!mayEdit}
          aria-label={`Delete "${task.title}"`}
          onClick={(e) => {
            e.stopPropagation()
            onDelete()
          }}
        >
          <svg width="13" height="13" viewBox="0 0 14 14" aria-hidden="true">
            <path
              d="M2.5 3.5h9M5.5 3.5V2.4h3v1.1M3.6 3.5l.5 8h5.8l.5-8"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </div>

      {expanded ? (
        <div className="task-editor" onClick={(e) => e.stopPropagation()}>
          <div className="task-notes-box">
            <textarea
              className="task-notes"
              ref={notesRef}
              rows={1}
              data-saved={saved === 'notes' ? 'true' : undefined}
              disabled={!mayEdit}
              value={notes}
              placeholder={captureCopy.notesPlaceholder}
              aria-label="Notes"
              onChange={(e) => setNotes(e.target.value)}
              onBlur={() => {
                if (notes !== (task.notes ?? '')) {
                  commit('notes', { notes: notes || null })
                }
              }}
            />

            {/* Nothing to copy, nothing to press. */}
            {notes.trim() ? (
              <button
                type="button"
                className="notes-copy"
                aria-label={sharedCopy.notesCopy}
                onClick={copyNotes}
              >
                {copied ? (
                  <span className="notes-copied">{sharedCopy.notesCopied}</span>
                ) : (
                  <svg
                    aria-hidden="true"
                    width="14"
                    height="14"
                    viewBox="0 0 14 14"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.2"
                    strokeLinejoin="round"
                  >
                    <rect x="5" y="5" width="7.2" height="7.2" rx="1.6" />
                    <path d="M9.4 3.4a1.6 1.6 0 0 0-1.6-1.6H3.4a1.6 1.6 0 0 0-1.6 1.6v4.4a1.6 1.6 0 0 0 1.6 1.6" />
                  </svg>
                )}
              </button>
            ) : null}
          </div>

          <div className="editor-row">
            <select
              className="attr-control"
              aria-label="Project"
              disabled={!mayEdit}
              value={task.project_id ?? ''}
              onChange={(e) => onUpdate({ project_id: e.target.value || null })}
            >
              <option value="">{captureCopy.noProject}</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>

            <input
              className="attr-control"
              type="date"
              aria-label="Due date"
              disabled={!mayEdit}
              value={task.due_date ?? ''}
              onChange={(e) => onUpdate({ due_date: e.target.value || null })}
            />

            {/* Only on a list with somebody else on it. On a project of your
                own there is nobody to hand anything to, and an empty picker
                would just be a question with one answer. */}
            {listMembers.length > 1 ? (
              <select
                className="attr-control"
                aria-label="Assigned to"
                value={task.assignee_id ?? ''}
                onChange={(e) =>
                  shared.onAssign(task.id, e.target.value || null)
                }
              >
                <option value="">{sharedCopy.assignNobody}</option>
                {listMembers.map((person) => (
                  <option key={person.userId} value={person.userId}>
                    {person.userId === shared.userId
                      ? sharedCopy.assignSelf
                      : person.label}
                  </option>
                ))}
              </select>
            ) : null}
          </div>

          {/* The thread. Only where there is somebody to say it to. */}
          {listMembers.length > 1 ? (
            <div className="task-thread">
              {thread.length === 0 ? (
                <p className="thread-empty">{sharedCopy.notesEmpty}</p>
              ) : (
                <ul className="thread-list">
                  {thread.map((note) => (
                    <li className="thread-note" key={note.id}>
                      <span className="thread-author">
                        {note.author_id === shared.userId
                          ? sharedCopy.notesYou
                          : (shared.people.get(note.author_id)?.label ??
                            sharedCopy.assignUnknown)}
                      </span>
                      <span className="thread-body">{note.body}</span>
                      {/* Yours to delete, nobody's to rewrite: a thread whose
                          words can change afterwards records nothing. */}
                      {note.author_id === shared.userId ? (
                        <button
                          className="thread-delete"
                          aria-label={sharedCopy.notesDeleteLabel}
                          onClick={() => shared.onDeleteNote(note.id)}
                        >
                          {sharedCopy.notesDelete}
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}

              <div className="thread-compose">
                <input
                  className="attr-control"
                  maxLength={2000}
                  placeholder={sharedCopy.notesPlaceholder}
                  aria-label="Add a note"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter') return
                    const body = draft.trim()
                    if (!body) return
                    setDraft('')
                    shared.onAddNote(task.id, body)
                  }}
                />
                <button
                  className="thread-send"
                  onClick={() => {
                    const body = draft.trim()
                    if (!body) return
                    setDraft('')
                    shared.onAddNote(task.id, body)
                  }}
                >
                  {sharedCopy.notesSend}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
