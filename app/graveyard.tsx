'use client'

import { useState } from 'react'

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
  if (tasks.length === 0) {
    return (
      <div className="empty">
        <p className="empty-title">{copy.empty}</p>
        <p className="empty-hint">{copy.emptyHint}</p>
      </div>
    )
  }

  return (
    <ul className="graveyard">
      {tasks.map((task) => (
        <Tombstone
          key={task.id}
          task={task}
          project={projects.find((p) => p.id === task.project_id) ?? null}
          onResurrect={() => onResurrect(task.id)}
          onHandOff={(name, note) => onHandOff(task.id, name, note)}
          onDeleteForever={() => onDeleteForever(task.id)}
        />
      ))}
    </ul>
  )
}

type Mode = 'rest' | 'handoff' | 'forever'

function Tombstone({
  task,
  project,
  onResurrect,
  onHandOff,
  onDeleteForever,
}: {
  task: Task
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
    <li className="tombstone">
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
