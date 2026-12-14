'use client'

import { useState } from 'react'

import { PROJECT_COLORS, normaliseColor, type ProjectColor } from '@/lib/colors'
import type { Project, View } from '@/lib/types'

import { Brand } from './brand'

type Counts = {
  all: number
  today: number
  done: number
  byProject: Map<string, number>
}

export function Sidebar({
  view,
  onSelect,
  projects,
  counts,
  email,
  enteringProjectId,
  theme,
  onCycleTheme,
  onCreateProject,
  onUpdateProject,
  onDeleteProject,
  onSignOut,
}: {
  view: View
  onSelect: (view: View) => void
  projects: Project[]
  counts: Counts
  email: string
  enteringProjectId: string | null
  theme: 'system' | 'light' | 'dark'
  onCycleTheme: () => void
  onCreateProject: (name: string) => void
  onUpdateProject: (id: string, patch: Partial<Project>) => void
  onDeleteProject: (id: string) => void
  onSignOut: () => void
}) {
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)

  function submit() {
    const trimmed = name.trim()
    if (trimmed) onCreateProject(trimmed.slice(0, 80))
    setName('')
    setAdding(false)
  }

  return (
    <nav className="sidebar" aria-label="Views and projects">
      <Brand />

      <div className="sidebar-section">
        <NavItem
          icon={<ListIcon />}
          label="all"
          count={counts.all}
          current={view.kind === 'all'}
          onClick={() => onSelect({ kind: 'all' })}
        />
        <NavItem
          icon={<SunIcon />}
          label="today"
          count={counts.today}
          current={view.kind === 'today'}
          onClick={() => onSelect({ kind: 'today' })}
        />
        <NavItem
          icon={<CheckBoxIcon />}
          label="done"
          count={counts.done}
          current={view.kind === 'done'}
          onClick={() => onSelect({ kind: 'done' })}
        />
      </div>

      <div className="sidebar-section">
        <p className="sidebar-label">projects</p>

        {projects.map((project) =>
          editingId === project.id ? (
            <ProjectEditor
              key={project.id}
              project={project}
              onSave={(patch) => {
                onUpdateProject(project.id, patch)
                setEditingId(null)
              }}
              onDelete={() => {
                onDeleteProject(project.id)
                setEditingId(null)
              }}
              onCancel={() => setEditingId(null)}
            />
          ) : (
            <div
              className="nav-row"
              key={project.id}
              data-entering={enteringProjectId === project.id ? 'true' : undefined}
            >
              <NavItem
                icon={
                  <span className="nav-dot-slot">
                    <span
                      className="project-dot"
                      data-color={normaliseColor(project.color)}
                    />
                  </span>
                }
                label={project.name}
                count={counts.byProject.get(project.id) ?? 0}
                current={view.kind === 'project' && view.projectId === project.id}
                onClick={() => onSelect({ kind: 'project', projectId: project.id })}
              />
              <button
                className="nav-edit"
                aria-label={`Edit ${project.name}`}
                onClick={() => setEditingId(project.id)}
              >
                <PencilIcon />
              </button>
            </div>
          ),
        )}

        {adding ? (
          <input
            className="attr-control"
            autoFocus
            maxLength={80}
            placeholder="project name"
            aria-label="New project name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={submit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submit()
              if (e.key === 'Escape') {
                setName('')
                setAdding(false)
              }
            }}
          />
        ) : (
          <button className="nav-item" onClick={() => setAdding(true)}>
            <span className="nav-dot-slot" aria-hidden="true">
              <PlusIcon />
            </span>
            <span className="nav-name">new project</span>
          </button>
        )}
      </div>

      <div className="sidebar-footer">
        <span className="avatar" aria-hidden="true">
          {initials(email)}
        </span>
        <span className="user-email" title={email}>
          {email}
        </span>
        <button
          className="theme-toggle"
          onClick={onCycleTheme}
          aria-label={`Theme: ${theme}. Change it.`}
          title={`theme: ${theme}`}
        >
          {theme === 'dark' ? <MoonIcon /> : theme === 'light' ? <SunIcon /> : <AutoIcon />}
        </button>
        <button
          className="theme-toggle"
          onClick={onSignOut}
          aria-label="Sign out"
          title="sign out"
        >
          <ExitIcon />
        </button>
      </div>
    </nav>
  )
}

/** "abdul.dayan@arbisoft.com" becomes "AD". */
function initials(email: string): string {
  const local = email.split('@')[0] ?? ''
  const parts = local.split(/[._-]+/).filter(Boolean)
  const letters = parts.slice(0, 2).map((p) => p[0] ?? '')
  return (letters.join('') || local.slice(0, 2)).toUpperCase()
}

function NavItem({
  icon,
  label,
  count,
  current,
  onClick,
}: {
  icon: React.ReactNode
  label: string
  count?: number
  current: boolean
  onClick: () => void
}) {
  return (
    <button className="nav-item" aria-current={current} onClick={onClick}>
      <span className="nav-icon" aria-hidden="true">
        {icon}
      </span>
      <span className="nav-name">{label}</span>
      {/* Keying on the value replays the tick when the number changes. */}
      {count ? (
        <span className="nav-count num" key={count}>
          {count}
        </span>
      ) : null}
    </button>
  )
}

function ProjectEditor({
  project,
  onSave,
  onDelete,
  onCancel,
}: {
  project: Project
  onSave: (patch: Partial<Project>) => void
  onDelete: () => void
  onCancel: () => void
}) {
  const [name, setName] = useState(project.name)
  const [colour, setColour] = useState<ProjectColor>(normaliseColor(project.color))
  const [confirmingDelete, setConfirmingDelete] = useState(false)

  function save() {
    const trimmed = name.trim()
    // Empty names violate the schema's check constraint.
    onSave({ name: trimmed ? trimmed.slice(0, 80) : project.name, color: colour })
  }

  return (
    <div className="project-editor">
      <input
        className="attr-control"
        autoFocus
        maxLength={80}
        aria-label="Project name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') save()
          if (e.key === 'Escape') onCancel()
        }}
      />

      <div className="swatch-grid" role="group" aria-label="Project colour">
        {PROJECT_COLORS.map((c) => (
          <button
            key={c.key}
            className="swatch"
            style={{ background: `var(--project-${c.key})` }}
            aria-label={c.label}
            aria-pressed={colour === c.key}
            onClick={() => setColour(c.key)}
          />
        ))}
      </div>

      {confirmingDelete ? (
        <>
          <p className="editor-warning">
            delete &ldquo;{project.name}&rdquo;? its tasks are kept and simply
            lose their project.
          </p>
          <div className="editor-actions">
            <button className="text-button" onClick={onDelete}>
              yes, delete
            </button>
            <button className="text-button" onClick={() => setConfirmingDelete(false)}>
              keep it
            </button>
          </div>
        </>
      ) : (
        <div className="editor-actions">
          <button className="text-button" onClick={() => setConfirmingDelete(true)}>
            delete
          </button>
          <button className="text-button" onClick={save}>
            save
          </button>
        </div>
      )}
    </div>
  )
}

/* --- Icons ---------------------------------------------------------------
   16px frame, 1.3px stroke, currentColor, never filled.

   Every glyph is drawn to the same optical box — ink spanning roughly 2.5 to
   13.5 on both axes, centred on 8. Matching the frame is not enough: a sun
   whose rays reached the frame edge read far larger than a list that stopped
   short of it, and the column looked misaligned even though every box sat on
   the same pixel.
   ------------------------------------------------------------------------- */

const S = {
  width: 16,
  height: 16,
  viewBox: '0 0 16 16',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.3,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
}

function ListIcon() {
  return (
    <svg {...S} aria-hidden="true">
      <path d="M5.75 3h7.5M5.75 8h7.5M5.75 13h7.5" />
      <path d="M2.75 3h.01M2.75 8h.01M2.75 13h.01" />
    </svg>
  )
}

function SunIcon() {
  return (
    <svg {...S} aria-hidden="true">
      <circle cx="8" cy="8" r="2.9" />
      <path d="M8 2.5v1.1M8 12.4v1.1M13.5 8h-1.1M3.6 8H2.5M11.9 4.1l-.78.78M4.88 11.12l-.78.78M11.9 11.9l-.78-.78M4.88 4.88l-.78-.78" />
    </svg>
  )
}

function CheckBoxIcon() {
  return (
    <svg {...S} aria-hidden="true">
      <rect x="2.65" y="2.65" width="10.7" height="10.7" rx="2.6" />
      <path d="M5.6 8.1l1.75 1.75 3.1-3.3" />
    </svg>
  )
}

function PlusIcon() {
  return (
    <svg {...S} aria-hidden="true">
      <path d="M8 2.9v10.2M2.9 8h10.2" />
    </svg>
  )
}

function PencilIcon() {
  return (
    <svg {...S} width={14} height={14} viewBox="0 0 16 16" aria-hidden="true">
      <path d="M10.6 2.9l2.5 2.5-7.6 7.6-3.2.7.7-3.2 7.6-7.6z" />
    </svg>
  )
}

function MoonIcon() {
  return (
    <svg {...S} aria-hidden="true">
      <path d="M13.2 9.3A5.4 5.4 0 1 1 6.7 2.8a4.7 4.7 0 0 0 6.5 6.5z" />
    </svg>
  )
}

function AutoIcon() {
  return (
    <svg {...S} aria-hidden="true">
      <circle cx="8" cy="8" r="5.35" />
      <path d="M8 2.65a5.35 5.35 0 0 1 0 10.7z" fill="currentColor" stroke="none" />
    </svg>
  )
}

function ExitIcon() {
  return (
    <svg {...S} aria-hidden="true">
      <path d="M6.4 13.35H3.1V2.65h3.3M9.9 10.6L12.85 8 9.9 5.4M12.85 8H6.2" />
    </svg>
  )
}
