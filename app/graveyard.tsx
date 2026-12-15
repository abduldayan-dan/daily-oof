'use client'

import { useCallback, useEffect, useState } from 'react'

import { normaliseColor } from '@/lib/colors'
import { graveyard as copy } from '@/lib/copy'
import { daysBetweenISO, formatCompleted, isoFromTimestamp } from '@/lib/dates'
import type { Project, Task } from '@/lib/types'

/** How long it was alive, and how long it had been ignored when it died. */
function lifespan(task: Task) {
  const died = isoFromTimestamp(task.buried_at ?? task.created_at)
  const born = isoFromTimestamp(task.created_at)
  const touched = isoFromTimestamp(task.last_touched_at ?? task.created_at)
  return {
    lived: Math.max(0, daysBetweenISO(born, died)),
    neglected: Math.max(0, daysBetweenISO(touched, died)),
  }
}

/**
 * The graveyard.
 *
 * Deleting a task brings it here rather than destroying it, so the only
 * question this screen has to answer is "what did I give up on, and do I want
 * it back". Tombstones are laid out to be screenshotted: the epitaph is the
 * whole point, so it gets the display face and the room to be read.
 */
export function Graveyard({
  tasks,
  projects,
  onResurrect,
  onHandOff,
  onDeleteForever,
}: {
  tasks: Task[]
  projects: Project[]
  onResurrect: (id: string) => void
  onHandOff: (id: string, name: string, note: string | null) => void
  onDeleteForever: (id: string) => void
}) {
  /**
   * How many stones are mid-decision.
   *
   * The drifting stops while any of them is, because a hand-off asks for a
   * name and "delete forever" asks whether you are sure — and things moving in
   * the corner of your eye while you answer a question is precisely where
   * decoration starts costing something.
   */
  const [deciding, setDeciding] = useState(0)
  const onDecide = useCallback((busy: boolean) => {
    setDeciding((n) => Math.max(0, n + (busy ? 1 : -1)))
  }, [])

  if (tasks.length === 0) {
    return (
      <div className="empty">
        <p className="empty-title">{copy.empty}</p>
        <p className="empty-hint">{copy.emptyHint}</p>
      </div>
    )
  }

  return (
    <div className="graveyard-ground" data-still={deciding > 0 ? 'true' : undefined}>
      <Ghosts />

      <ul className="graveyard">
        {tasks.map((task, index) => (
          <Tombstone
            key={task.id}
            task={task}
            index={index}
            project={projects.find((p) => p.id === task.project_id) ?? null}
            onDecide={onDecide}
            onResurrect={() => onResurrect(task.id)}
            onHandOff={(name, note) => onHandOff(task.id, name, note)}
            onDeleteForever={() => onDeleteForever(task.id)}
          />
        ))}
      </ul>
    </div>
  )
}

/**
 * Four of them, drifting up behind the stones and fading out.
 *
 * Positions and timings are fixed in CSS rather than randomised, because a
 * random value picked during render differs between the server and the browser
 * and costs a hydration mismatch — a flourish is not worth React throwing the
 * tree away and rebuilding it.
 *
 * The layer is inert: no pointer events, hidden from screen readers, and
 * stacked under the stones, so the epitaphs are never drifted over and their
 * contrast is unchanged.
 */
function Ghosts() {
  return (
    <div className="ghosts" aria-hidden="true">
      {[0, 1, 2, 3].map((i) => (
        <span className="ghost" key={i}>
          <GhostIcon />
        </span>
      ))}
    </div>
  )
}

/** One path, even-odd filled, so the eyes are holes rather than a second
 *  colour that would have to be kept in step with the background. */
function GhostIcon() {
  return (
    <svg viewBox="0 0 40 52" fill="currentColor" fillRule="evenodd">
      <path
        d="M20 3c8.3 0 14 6.4 14 15v30l-4.7-3.8-4.6 3.8-4.7-3.8-4.6 3.8L10.7 44 6 47.8V18C6 9.4 11.7 3 20 3Z
           M11.6 21a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0Z
           M23.4 21a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0Z"
      />
    </svg>
  )
}

type Mode = 'rest' | 'handoff' | 'forever'

function Tombstone({
  task,
  index,
  project,
  onDecide,
  onResurrect,
  onHandOff,
  onDeleteForever,
}: {
  task: Task
  index: number
  onDecide: (busy: boolean) => void
  project: Project | null
  onResurrect: () => void
  onHandOff: (name: string, note: string | null) => void
  onDeleteForever: () => void
}) {
  const [mode, setMode] = useState<Mode>('rest')
  const [name, setName] = useState('')
  const [note, setNote] = useState('')
  const [nameError, setNameError] = useState(false)

  const { lived, neglected } = lifespan(task)

  // Reported from an effect rather than from each setMode call, so the count
  // is released even if this stone unmounts mid-decision — which it does, the
  // moment a hand-off succeeds and the task leaves the graveyard.
  useEffect(() => {
    if (mode === 'rest') return
    onDecide(true)
    return () => onDecide(false)
  }, [mode, onDecide])

  function handOff() {
    const trimmed = name.trim()
    if (!trimmed) {
      setNameError(true)
      return
    }
    onHandOff(trimmed.slice(0, 120), note.trim() ? note.trim().slice(0, 500) : null)
  }

  function cancel() {
    setMode('rest')
    setName('')
    setNote('')
    setNameError(false)
  }

  return (
    <li
      className="tombstone"
      /* Capped so a long graveyard does not take four seconds to arrive. */
      style={{ '--settle-delay': `${Math.min(index, 7) * 55}ms` } as React.CSSProperties}
    >
      {/* Peeks over the dome on hover, on pointers that can hover. Decorative
          and inert — it sits behind the stone and is never the thing you are
          reaching for. */}
      <span className="tombstone-peek" aria-hidden="true">
        <GhostIcon />
      </span>

      <p className="tombstone-epitaph">{copy.epitaph(task.title, neglected)}</p>

      <div className="tombstone-meta">
        {project ? (
          <span className="task-meta-item">
            <span className="project-dot" data-color={normaliseColor(project.color)} />
            {project.name}
          </span>
        ) : null}
        <span className="task-meta-item num">{copy.lived(lived)}</span>
        {task.buried_at ? (
          <span className="task-meta-item">
            {copy.diedOn(formatCompleted(task.buried_at))}
          </span>
        ) : null}
      </div>

      {mode === 'rest' ? (
        <div className="tombstone-actions">
          <button className="text-button" onClick={onResurrect}>
            {copy.resurrect}
          </button>
          <button className="text-button" onClick={() => setMode('handoff')}>
            {copy.handOff}
          </button>
          <button
            className="text-button"
            data-danger="true"
            onClick={() => setMode('forever')}
          >
            {copy.forever}
          </button>
        </div>
      ) : null}

      {mode === 'handoff' ? (
        <div className="tombstone-form">
          <label className="field-label">
            {copy.handOffName}
            <input
              className="attr-control"
              autoFocus
              maxLength={120}
              placeholder={copy.handOffNamePlaceholder}
              value={name}
              onChange={(e) => {
                setName(e.target.value)
                setNameError(false)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handOff()
                if (e.key === 'Escape') cancel()
              }}
            />
          </label>

          <label className="field-label">
            {copy.handOffNote}
            <input
              className="attr-control"
              maxLength={500}
              placeholder={copy.handOffNotePlaceholder}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handOff()
                if (e.key === 'Escape') cancel()
              }}
            />
          </label>

          {nameError ? (
            <p className="editor-warning" role="alert">
              {copy.handOffNeedsName}
            </p>
          ) : null}

          <div className="editor-actions">
            <button className="text-button" onClick={cancel}>
              {copy.handOffCancel}
            </button>
            <button className="text-button" onClick={handOff}>
              {copy.handOffConfirm}
            </button>
          </div>
        </div>
      ) : null}

      {/* The only confirm in the app, and the only thing that destroys data.
          It names the task rather than saying "this item", so a mis-click on
          the wrong tombstone is caught by reading one line. */}
      {mode === 'forever' ? (
        <div className="tombstone-form" role="alertdialog" aria-label={copy.foreverTitle(task.title)}>
          {/* The brief's exact wording, and it names the task on purpose: the
              epitaph above says the same thing in character, which is not the
              same as being told plainly what is about to happen. */}
          <p className="forever-title">{copy.foreverTitle(task.title)}</p>
          <p className="editor-warning">{copy.foreverWarning}</p>
          <div className="editor-actions">
            <button className="text-button" autoFocus onClick={cancel}>
              {copy.foreverCancel}
            </button>
            <button className="text-button" data-danger="true" onClick={onDeleteForever}>
              {copy.foreverConfirm}
            </button>
          </div>
        </div>
      ) : null}
    </li>
  )
}
