'use client'

import { useEffect, useMemo, useState } from 'react'

import { cockpit as copy, shared as sharedCopy } from '@/lib/copy'
import {
  daysBetweenISO,
  formatCompleted,
  isoFromTimestamp,
  weekStartISO,
} from '@/lib/dates'
import { isLive, selectHandedOff } from '@/lib/sort'
import type { Project, ProjectMember, Task } from '@/lib/types'

import { SharePanel, type Person } from './share-panel'
import type { SharedRow } from './task-row'
import { TaskList } from './task-list'

type RowProps = {
  projects: Project[]
  todayIso: string
  draggable: boolean
  expandedId: string | null
  completing: Set<string>
  enteringId: string | null
  deletingId: string | null
  restoringId: string | null
  onExpand: (id: string) => void
  onToggle: (task: Task) => void
  onUpdate: (id: string, patch: Partial<Task>) => Promise<boolean>
  onDelete: (id: string) => void
  onReorder: (id: string, toIndex: number, siblings: Task[]) => void
  shared: SharedRow
}

/**
 * Where Was I?
 *
 * One screen that answers, for a project you have not opened in a month: what
 * is open, what is stuck, who has what, and what is already done. The order is
 * the brief's and it is the argument — status first because it is the one
 * thing no column can tell you, and the done record last because it is the
 * reward for scrolling.
 */
export function ProjectCockpit({
  project,
  tasks,
  members,
  people,
  isOwner,
  isShared,
  query,
  onQuery,
  onStatus,
  onTakeBack,
  onInvite,
  onRemoveMember,
  ...row
}: RowProps & {
  project: Project
  /** Every task in this project, in whatever state. */
  tasks: Task[]
  /** Every membership on this list, pending ones included. */
  members: ProjectMember[]
  people: Map<string, Person>
  isOwner: boolean
  /** Somebody else is on it. A list of one is just a project. */
  isShared: boolean
  query: string
  onQuery: (value: string) => void
  onStatus: (line: string | null) => void
  onTakeBack: (id: string) => void
  onInvite: (email: string) => Promise<boolean>
  onRemoveMember: (memberId: string) => void
}) {
  const [sharing, setSharing] = useState(false)
  const { todayIso } = row

  /**
   * Newest first, and nothing reorders it.
   *
   * This list was grouped by rot stage, worst first, which meant a task
   * silently jumped to the top of its project on the day it turned fourteen —
   * you would come back to a project and find it rearranged by something you
   * did not do. The rot is still on every row, where it says the same thing
   * without moving anything.
   *
   * Most recently added at the top, because what you just put in a project is
   * what you are most likely to be looking for, and a thing that has been open
   * sixty-eight days does not earn the first line by having been ignored the
   * longest.
   *
   * That is the default, not the law. Drag anything and this project keeps the
   * order you gave it, in project_position — its own column, so arranging a
   * project leaves "all" alone. A task that has never been placed sorts above
   * the ones that have, which keeps the promise the default makes either way:
   * the newest thing is the first thing.
   */
  const open = useMemo(
    () =>
      tasks
        .filter(isLive)
        .sort((a, b) => {
          const ap = a.project_position
          const bp = b.project_position
          if (ap != null && bp != null) return ap - bp
          if (ap != null) return 1
          if (bp != null) return -1
          return (b.created_at ?? '').localeCompare(a.created_at ?? '')
        }),
    [tasks],
  )

  const handed = useMemo(() => selectHandedOff(tasks, project.id), [tasks, project.id])

  const done = useMemo(() => {
    const q = query.trim().toLowerCase()
    const finished = tasks
      .filter((t) => t.completed_at && !t.buried_at)
      .filter((t) =>
        q
          ? t.title.toLowerCase().includes(q) || (t.notes ?? '').toLowerCase().includes(q)
          : true,
      )
      .sort((a, b) => (b.completed_at ?? '').localeCompare(a.completed_at ?? ''))

    // Grouped by the Monday of the week each was finished, newest week first.
    const weeks: { key: string; label: string; tasks: Task[] }[] = []
    for (const task of finished) {
      const key = weekStartISO(isoFromTimestamp(task.completed_at!))
      const last = weeks[weeks.length - 1]
      if (last && last.key === key) last.tasks.push(task)
      else weeks.push({ key, label: weekLabel(key, todayIso), tasks: [task] })
    }
    return weeks
  }, [tasks, query, todayIso])

  const active = members.filter((m) => m.status === 'active' && m.user_id)

  return (
    <div className="cockpit">
      {/* Who can see this, and the way in to changing it. Shown on every
          project: a list of one is where sharing starts. */}
      <div className="cockpit-people">
        {isShared ? (
          <span className="face-pile" aria-label={sharedCopy.sharedWith(active.length)}>
            {active.map((member) => (
              <span className="share-avatar" key={member.id} title={
                member.user_id ? people.get(member.user_id)?.label : undefined
              }>
                {member.user_id ? (people.get(member.user_id)?.initials ?? '?') : '?'}
              </span>
            ))}
          </span>
        ) : null}
        <button
          className="cockpit-share"
          aria-expanded={sharing}
          onClick={() => setSharing((open) => !open)}
        >
          {sharedCopy.share}
        </button>
      </div>

      {sharing ? (
        <SharePanel
          projectName={project.name}
          members={members}
          people={people}
          isOwner={isOwner}
          onInvite={onInvite}
          onRemove={onRemoveMember}
          onClose={() => setSharing(false)}
        />
      ) : null}

      {/* Only the owner writes the status line: it is the list's own account
          of itself, not a comment anybody can overwrite. */}
      <StatusLine
        project={project}
        todayIso={todayIso}
        editable={!isShared || isOwner}
        onSave={onStatus}
      />

      <section className="cockpit-section">
        <div className="section-heading">
          <h2 className="section-title">{copy.openHeading}</h2>
          <span className="section-count">
            <span className="num">{open.length}</span> open
          </span>
        </div>

        {open.length === 0 ? (
          <p className="cockpit-empty">{copy.openEmpty}</p>
        ) : (
          <TaskList tasks={open} {...row} />
        )}
      </section>

      {handed.length > 0 ? (
        <section className="cockpit-section">
          <div className="section-heading">
            <h2 className="section-title">{copy.handedHeading}</h2>
            <span className="section-count">
              <span className="num">{handed.length}</span> out
            </span>
          </div>

          <ul className="handed-list">
            {handed.map((task) => (
              <li className="handed-row" key={task.id}>
                <p className="task-title">{task.title}</p>
                <div className="task-meta">
                  <span className="task-meta-item">
                    {copy.handedLine(
                      task.handed_off_to ?? 'someone',
                      Math.max(
                        0,
                        daysBetweenISO(isoFromTimestamp(task.handed_off_at!), todayIso),
                      ),
                    )}
                  </span>
                  <span className="task-meta-item">
                    {formatCompleted(task.handed_off_at!)}
                  </span>
                </div>
                {task.handed_off_note ? (
                  <p className="handed-note">{task.handed_off_note}</p>
                ) : null}
                <button className="text-button" onClick={() => onTakeBack(task.id)}>
                  {copy.takeBack}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="cockpit-section">
        <div className="section-heading">
          <h2 className="section-title">{copy.doneHeading}</h2>
          <span className="section-count">
            <span className="num">{done.reduce((n, w) => n + w.tasks.length, 0)}</span>{' '}
            survived
          </span>
        </div>

        {/* Never archived, never collapsed, always searchable. The record is
            the thing you came here for after a month away. */}
        <input
          className="attr-control"
          type="search"
          placeholder={copy.doneSearch}
          aria-label={copy.doneSearch}
          value={query}
          onChange={(e) => onQuery(e.target.value)}
        />

        {done.length === 0 ? (
          <p className="cockpit-empty">{copy.doneEmpty}</p>
        ) : (
          done.map((week) => (
            <div className="cockpit-week" key={week.key}>
              <p className="cockpit-week-label">{week.label}</p>
              <ul className="done-record">
                {week.tasks.map((task) => (
                  <li className="done-record-row" key={task.id}>
                    <span className="task-title">{task.title}</span>
                    <span className="task-meta-item">
                      {formatCompleted(task.completed_at!)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
      </section>
    </div>
  )
}

function weekLabel(weekStart: string, todayIso: string): string {
  const current = weekStartISO(todayIso)
  if (weekStart === current) return copy.thisWeek
  if (daysBetweenISO(weekStart, current) === 7) return copy.lastWeek
  return copy.weekOf(formatCompleted(`${weekStart}T12:00:00`))
}

/**
 * The status line: one sentence saying where this actually stands.
 *
 * Edited in place rather than behind a pencil. The whole value of the line is
 * that it is cheap to keep current, and a dialog is not cheap.
 */
function StatusLine({
  project,
  todayIso,
  editable,
  onSave,
}: {
  project: Project
  todayIso: string
  editable: boolean
  onSave: (line: string | null) => void
}) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(project.status_line ?? '')

  useEffect(() => {
    setValue(project.status_line ?? '')
  }, [project.id, project.status_line])

  function commit() {
    const trimmed = value.trim()
    setEditing(false)
    const next = trimmed ? trimmed.slice(0, 280) : null
    if (next !== (project.status_line ?? null)) onSave(next)
  }

  const age = project.status_updated_at
    ? Math.max(0, daysBetweenISO(isoFromTimestamp(project.status_updated_at), todayIso))
    : null

  if (editing && editable) {
    return (
      <div className="cockpit-status">
        <input
          className="capture-input cockpit-status-input"
          autoFocus
          maxLength={280}
          placeholder={copy.statusPlaceholder}
          aria-label="Project status"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
            if (e.key === 'Escape') {
              setValue(project.status_line ?? '')
              setEditing(false)
            }
          }}
        />
      </div>
    )
  }

  return (
    <div className="cockpit-status">
      <button
        className="cockpit-status-line"
        data-empty={project.status_line ? undefined : 'true'}
        onClick={() => { if (editable) setEditing(true) }}
        disabled={!editable}
      >
        {project.status_line ?? copy.statusEmpty}
      </button>
      <span className="cockpit-status-age">
        {age == null ? copy.statusNever : copy.statusUpdated(age)}
      </span>
    </div>
  )
}
