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

/* --- Icons: 16px, 1.3px stroke, currentColor, never filled ---------------- */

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
      <path d="M5.5 4h7M5.5 8h7M5.5 12h7M3 4h.01M3 8h.01M3 12h.01" />
    </svg>
  )
}

function SunIcon() {
  return (
    <svg {...S} aria-hidden="true">
      <circle cx="8" cy="8" r="3" />
      <path d="M8 1.5v1.2M8 13.3v1.2M14.5 8h-1.2M2.7 8H1.5M12.6 3.4l-.85.85M4.25 11.75l-.85.85M12.6 12.6l-.85-.85M4.25 4.25l-.85-.85" />
    </svg>
  )
}

function CheckBoxIcon() {
  return (
    <svg {...S} aria-hidden="true">
      <rect x="2.5" y="2.5" width="11" height="11" rx="2.5" />
      <path d="M5.5 8.2l1.8 1.8 3.4-3.6" />
    </svg>
  )
}

function PlusIcon() {
  return (
    <svg {...S} width={12} height={12} viewBox="0 0 12 12" aria-hidden="true">
      <path d="M6 2.5v7M2.5 6h7" />
    </svg>
  )
}

function PencilIcon() {
  return (
    <svg {...S} width={13} height={13} viewBox="0 0 14 14" aria-hidden="true">
      <path d="M9.4 2.3l2.3 2.3-7 7-2.9.6.6-2.9 7-7z" />
    </svg>
  )
}

function MoonIcon() {
  return (
    <svg {...S} aria-hidden="true">
      <path d="M13 9.4A5.3 5.3 0 1 1 6.6 3a4.6 4.6 0 0 0 6.4 6.4z" />
    </svg>
  )
}

function AutoIcon() {
  return (
    <svg {...S} aria-hidden="true">
      <circle cx="8" cy="8" r="5.3" />
      <path d="M8 2.7v10.6" />
      <path d="M8 13.3a5.3 5.3 0 0 0 0-10.6" fill="currentColor" stroke="none" />
    </svg>
  )
}

function ExitIcon() {
  return (
    <svg {...S} aria-hidden="true">
      <path d="M6 13.5H3.5v-11H6M9.5 10.5L12.5 8 9.5 5.5M12.5 8H6" />
    </svg>
  )
}
