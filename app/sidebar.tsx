'use client'

import { useEffect, useState } from 'react'

import { PROJECT_COLORS, normaliseColor, type ProjectColor } from '@/lib/colors'
import {
  storeSharedOpen,
  storeTheRestOpen,
  storedSharedOpen,
  storedTheRestOpen,
} from '@/lib/eggs'
import { fun, graveyard, nav, sweep } from '@/lib/copy'
import type { Project, View } from '@/lib/types'

import { Brand } from './brand'
import { PeopleIcon } from './share-panel'

type Counts = {
  all: number
  today: number
  done: number
  byProject: Map<string, number>
  graveyard: number
  /** Tasks the weekly sweep will ask about. A number, never a notification. */
  dying: number
}

export function Sidebar({
  view,
  onSelect,
  projects,
  sharedProjectIds,
  ownedProjectIds,
  unseenProjectIds,
  counts,
  killsThisWeek,
  email,
  enteringProjectId,
  theme,
  muted,
  onCycleTheme,
  onToggleMute,
  onCreateProject,
  onCreateSharedOof,
  onUpdateProject,
  onDeleteProject,
  onSignOut,
}: {
  view: View
  onSelect: (view: View) => void
  projects: Project[]
  /** Lists made as shared oofs, whether or not anybody has accepted yet. */
  sharedProjectIds: ReadonlySet<string>
  ownedProjectIds: ReadonlySet<string>
  /** Shared lists with something new in them since you last looked. */
  unseenProjectIds: ReadonlySet<string>
  counts: Counts
  killsThisWeek: number
  email: string
  enteringProjectId: string | null
  theme: 'system' | 'light' | 'dark'
  muted: boolean
  onCycleTheme: () => void
  onToggleMute: () => void
  onCreateProject: (name: string) => void
  /** Makes the list, opens it, and opens the invite panel on top of it. */
  onCreateSharedOof: (name: string) => void
  onUpdateProject: (id: string, patch: Partial<Project>) => void
  onDeleteProject: (id: string) => void
  onSignOut: () => void
}) {
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [addingShared, setAddingShared] = useState(false)
  const [sharedName, setSharedName] = useState('')

  function submitShared() {
    const trimmed = sharedName.trim()
    setSharedName('')
    setAddingShared(false)
    if (trimmed) onCreateSharedOof(trimmed.slice(0, 80))
  }

  // Open is what the server renders, and the stored preference is applied
  // after mount. Reading localStorage during render instead looks like it
  // avoids a frame of flicker, and in fact mismatches hydration — React
  // discards the tree and rebuilds it, which is the louder failure.
  const [restOpen, setRestOpen] = useState(true)
  const [sharedOpen, setSharedOpen] = useState(true)

  useEffect(() => {
    setRestOpen(storedTheRestOpen())
    setSharedOpen(storedSharedOpen())
  }, [])

  // Being on a view you cannot see in the nav is disorienting, so the section
  // is forced open whenever one of its own views is current. The stored
  // preference is untouched — leave that view and it closes again.
  const restIsCurrent =
    view.kind === 'graveyard' || view.kind === 'sweep' || view.kind === 'wrapped'
  const showRest = restOpen || restIsCurrent

  function toggleRest() {
    const next = !restOpen
    setRestOpen(next)
    storeTheRestOpen(next)
  }

  function toggleShared() {
    const next = !sharedOpen
    setSharedOpen(next)
    storeSharedOpen(next)
  }

  function submit() {
    const trimmed = name.trim()
    if (trimmed) onCreateProject(trimmed.slice(0, 80))
    setName('')
    setAdding(false)
  }

  /**
   * A list in the sidebar: the same row whether it sits loose under
   * "projects" or inside one of your folders. Written once so the two can
   * never drift apart.
   */
  const renderProject = (project: Project) =>
    editingId === project.id ? (
      <ProjectEditor
        key={project.id}
        project={project}
        canRename={!sharedProjectIds.has(project.id) || ownedProjectIds.has(project.id)}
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
            sharedProjectIds.has(project.id) ? (
              <span className="nav-dot-slot">
                <PeopleIcon />
              </span>
            ) : (
              <span className="nav-dot-slot">
                <span
                  className="project-dot"
                  data-color={normaliseColor(project.color)}
                />
              </span>
            )
          }
          label={project.name}
          count={counts.byProject.get(project.id) ?? 0}
          current={view.kind === 'project' && view.projectId === project.id}
          /* Subtle on purpose: this replaces notifications, and it is the
             only thing in the app allowed to say "look at me". */
          unseen={unseenProjectIds.has(project.id)}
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
    )

  // Two kinds of list, and which one a list is was decided when it was made.
  // Nothing moves between these on its own.
  const ownProjects = projects.filter((p) => !sharedProjectIds.has(p.id))
  const sharedOofs = projects.filter((p) => sharedProjectIds.has(p.id))

  // Being on a list you cannot see in the nav is disorienting, so the section
  // opens itself when one of its own lists is current — the same courtesy
  // "the rest" gets, and the stored preference is left alone.
  const sharedIsCurrent =
    view.kind === 'project' && sharedProjectIds.has(view.projectId)
  const showShared = sharedOpen || sharedIsCurrent || addingShared

  return (
    <nav className="sidebar" aria-label="Views and projects">
      <Brand />

      {/* The three everyday views lead. Everything below is either yours
          (projects) or occasional (the rest). */}
      <div className="sidebar-section">
        <NavItem
          icon={<ListIcon />}
          label={nav.all}
          count={counts.all}
          current={view.kind === 'all'}
          onClick={() => onSelect({ kind: 'all' })}
        />
        <NavItem
          icon={<SunIcon />}
          label={nav.today}
          count={counts.today}
          current={view.kind === 'today'}
          onClick={() => onSelect({ kind: 'today' })}
        />
        <NavItem
          icon={<CheckBoxIcon />}
          label={nav.done}
          count={counts.done}
          current={view.kind === 'done'}
          onClick={() => onSelect({ kind: 'done' })}
        />
      </div>

      <div className="sidebar-section">
        <p className="sidebar-label">{nav.projects}</p>

        {ownProjects.map(renderProject)}

        {adding ? (
          <input
            className="attr-control"
            autoFocus
            maxLength={80}
            placeholder={nav.newProjectPlaceholder}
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
            <span className="nav-name">{nav.newProject}</span>
          </button>
        )}
      </div>

      {/* Shared oofs. A fixed section, not a folder anybody made: every list
          you own or are on, in one place, so "what do other people expect of
          me" is answerable without hunting. It collapses, because on a quiet
          day you should be able to put it away. */}
      <div className="sidebar-section">
        <button
          className="sidebar-disclosure"
          aria-expanded={showShared}
          aria-controls="sidebar-shared-oofs"
          aria-label={showShared ? nav.sharedOofsCollapse : nav.sharedOofsExpand}
          onClick={toggleShared}
        >
          <span className="nav-icon" aria-hidden="true">
            <ChevronIcon open={showShared} />
          </span>
          <span className="nav-name">{nav.sharedOofs}</span>
        </button>

        <div id="sidebar-shared-oofs" hidden={!showShared}>
          {sharedOofs.map(renderProject)}

          {addingShared ? (
            <div className="shared-new">
              <input
                className="attr-control"
                autoFocus
                maxLength={80}
                placeholder={nav.newSharedOofPlaceholder}
                aria-label="Name the shared oof"
                value={sharedName}
                onChange={(e) => setSharedName(e.target.value)}
                /* No submit on blur, unlike a project. This one has a
                   consequence beyond itself — it opens the invite panel — so
                   clicking away cancels rather than creates. */
                onBlur={() => {
                  setSharedName('')
                  setAddingShared(false)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') submitShared()
                  if (e.key === 'Escape') {
                    setSharedName('')
                    setAddingShared(false)
                  }
                }}
              />
              <p className="shared-new-hint">{nav.newSharedOofHint}</p>
            </div>
          ) : (
            <button
              className="nav-item"
              onClick={() => {
                setSharedOpen(true)
                storeSharedOpen(true)
                setAddingShared(true)
              }}
            >
              <span className="nav-dot-slot" aria-hidden="true">
                <PlusIcon />
              </span>
              <span className="nav-name">{nav.newSharedOof}</span>
            </button>
          )}
        </div>
      </div>

      {/* Three views you visit on purpose, not daily, so they fold away.
          Collapsed, the header still carries the number of tasks waiting on a
          verdict — hiding the section should quieten the nav, not silently
          bury the one thing in it that is asking for something. */}
      <div className="sidebar-section">
        <button
          className="sidebar-disclosure"
          aria-expanded={showRest}
          aria-controls="sidebar-the-rest"
          onClick={toggleRest}
        >
          <span className="nav-icon" aria-hidden="true">
            <ChevronIcon open={showRest} />
          </span>
          <span className="nav-name">{nav.theRest}</span>
          {!showRest && counts.dying > 0 ? (
            <span
              className="nav-count num"
              aria-label={nav.theRestPending(counts.dying)}
            >
              {counts.dying}
            </span>
          ) : null}
        </button>

        <div id="sidebar-the-rest" hidden={!showRest}>
          <NavItem
            icon={<TombstoneIcon />}
            label={graveyard.navLabel}
            count={counts.graveyard}
            current={view.kind === 'graveyard'}
            onClick={() => onSelect({ kind: 'graveyard' })}
          />
          <NavItem
            icon={<BroomIcon />}
            label={sweep.navLabel}
            count={counts.dying}
            current={view.kind === 'sweep'}
            onClick={() => onSelect({ kind: 'sweep' })}
          />
          <NavItem
            icon={<CardIcon />}
            label={fun.wrapped.navLabel}
            current={view.kind === 'wrapped'}
            onClick={() => onSelect({ kind: 'wrapped' })}
          />

          {/* The verdict line, spelled out. The count beside "sweep" is the
              number; this says what it is for. */}
          {counts.dying > 0 ? (
            <p className="sidebar-note">
              {counts.dying === 1 ? sweep.verdictCountOne : sweep.verdictCount(counts.dying)}
            </p>
          ) : null}

          {killsThisWeek > 0 ? (
            <p className="sidebar-note num">{fun.killsThisWeek(killsThisWeek)}</p>
          ) : null}
        </div>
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
          aria-label={nav.themeLabel(theme)}
          title={nav.theme(theme)}
        >
          {theme === 'dark' ? <MoonIcon /> : theme === 'light' ? <SunIcon /> : <AutoIcon />}
        </button>
        <button
          className="theme-toggle"
          onClick={onToggleMute}
          aria-pressed={!muted}
          aria-label={muted ? fun.muteOff : fun.muteOn}
          title={muted ? fun.muteOff : fun.muteOn}
        >
          {muted ? <MutedIcon /> : <SoundIcon />}
        </button>
        <button
          className="theme-toggle"
          onClick={onSignOut}
          aria-label="Sign out"
          title={nav.signOut}
        >
          <ExitIcon />
        </button>
      </div>
    </nav>
  )
}

/** Points right when closed, down when open. Rotated, not swapped, so the
 *  turn reads as the same object moving. */
function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg
      className="chevron"
      data-open={open ? 'true' : undefined}
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M6 4l4 4-4 4" />
    </svg>
  )
}

/** Two figures: a list with somebody else on it. */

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
  unseen,
  onClick,
}: {
  icon: React.ReactNode
  label: string
  count?: number
  current: boolean
  /** Something new in a shared list since you last opened it. */
  unseen?: boolean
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
      {unseen ? (
        <>
          <span className="nav-unseen" aria-hidden="true" />
          <span className="sr-only">{nav.newActivityLabel}</span>
        </>
      ) : null}
    </button>
  )
}

function ProjectEditor({
  project,
  canRename,
  onSave,
  onDelete,
  onCancel,
}: {
  project: Project
  /** False on a shared list you are only a member of: renaming is the owner's. */
  canRename: boolean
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
        disabled={!canRename}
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
          <p className="editor-warning">{nav.projectDeleteWarning(project.name)}</p>
          <div className="editor-actions">
            <button className="text-button" onClick={onDelete}>
              {nav.projectDeleteConfirm}
            </button>
            <button className="text-button" onClick={() => setConfirmingDelete(false)}>
              {nav.projectDeleteCancel}
            </button>
          </div>
        </>
      ) : (
        <div className="editor-actions">
          <button className="text-button" onClick={() => setConfirmingDelete(true)}>
            {nav.projectDelete}
          </button>
          <button className="text-button" onClick={save}>
            {nav.projectSave}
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

/* A headstone: domed top on a flat base, with the ground line under it. */
function TombstoneIcon() {
  return (
    <svg {...S} aria-hidden="true">
      <path d="M4.2 12.9V7.1a3.8 3.8 0 0 1 7.6 0v5.8" />
      <path d="M2.6 12.9h10.8" />
      <path d="M8 6.4v3.4M6.7 7.8h2.6" />
    </svg>
  )
}

/* A broom, angled so it reads as sweeping rather than as a flag. */
function BroomIcon() {
  return (
    <svg {...S} aria-hidden="true">
      <path d="M13.2 2.8 7.4 8.6" />
      <path d="M9.1 6.9 3.1 12.9h4.1l3.6-3.6z" />
      <path d="M5.3 10.7l1.9 2.2" />
    </svg>
  )
}

/* The wrapped card: a page with its numbers on it. */
function CardIcon() {
  return (
    <svg {...S} aria-hidden="true">
      <rect x="3.1" y="2.65" width="9.8" height="10.7" rx="1.6" />
      <path d="M5.6 6.1h4.8M5.6 8.6h4.8M5.6 11.1h2.6" />
    </svg>
  )
}

function SoundIcon() {
  return (
    <svg {...S} aria-hidden="true">
      <path d="M7.4 3.2 4.6 5.8H2.7v4.4h1.9l2.8 2.6z" />
      <path d="M10 6.1a3.1 3.1 0 0 1 0 3.8M12 4.4a5.6 5.6 0 0 1 0 7.2" />
    </svg>
  )
}

function MutedIcon() {
  return (
    <svg {...S} aria-hidden="true">
      <path d="M7.4 3.2 4.6 5.8H2.7v4.4h1.9l2.8 2.6z" />
      <path d="M10.2 6.4l3.1 3.2M13.3 6.4l-3.1 3.2" />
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
