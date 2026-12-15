import { notFound } from 'next/navigation'

import { todayISO } from '@/lib/dates'
import type { Project, Task } from '@/lib/types'

import { Workspace } from '../workspace'

/**
 * Design preview with fixed mock data.
 *
 * Lets you work on globals.css without signing in or having a database — open
 * /design-preview, edit the CSS, watch it reload.
 *
 * The ids are real UUIDs on purpose. Postgres rejects a malformed uuid outright,
 * so short ids like '1' made every write fail and roll back, which hid anything
 * that only happens after a successful change — the cleared-view state and its
 * confetti in particular. With valid uuids the write simply matches no rows and
 * the UI behaves as it would for real. Nothing is ever persisted either way.
 *
 * Never reachable in production. The 404 below is the real guard; the matching
 * entry in the middleware allow list only keeps you from being redirected to
 * /login while developing.
 */

function iso(offsetDays: number) {
  const d = new Date()
  d.setDate(d.getDate() + offsetDays)
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${month}-${day}`
}

/**
 * A timestamp N days back. Every fixture is relative to today so the rot
 * stages, the week groupings in the done record and the graveyard's ages all
 * stay meaningful however long this file sits here.
 */
function stamp(offsetDays: number) {
  const d = new Date()
  d.setDate(d.getDate() + offsetDays)
  d.setHours(9, 0, 0, 0)
  return d.toISOString()
}

const U = '00000000-0000-4000-8000-0000000000'

const projects: Project[] = [
  { id: `${U}a1`, user_id: `${U}00`, name: 'Onboarding', color: 'sky', archived: false, created_at: '2026-01-01', status_line: 'waiting on client feedback for v2 flows', status_updated_at: stamp(-6) },
  { id: `${U}a2`, user_id: `${U}00`, name: 'Design system', color: 'mint', archived: false, created_at: '2026-01-02', status_line: null, status_updated_at: null },
  { id: `${U}a3`, user_id: `${U}00`, name: 'Q4 release', color: 'salmon', archived: false, created_at: '2026-01-03', status_line: null, status_updated_at: null },
]

const base = {
  user_id: `${U}00`,
  notes: null,
  completed_at: null,
  position: null,
  /* Null everywhere, so the preview shows a project in its default state:
     newest first, never arranged by hand. */
  project_position: null,
  updated_at: stamp(0),
  last_touched_at: stamp(0),
  buried_at: null,
  handed_off_to: null,
  handed_off_note: null,
  handed_off_at: null,
}

/* One task per rot stage, plus a grave, a handoff and a done record spanning
   three weeks — so every screen added by the build brief has something to
   draw without a database. */
const tasks: Task[] = [
  // fresh
  { ...base, id: `${U}01`, project_id: `${U}a1`, title: 'Audit checkout flow against the design system', due_date: iso(-3), priority: true, position: 1000, created_at: stamp(-1), last_touched_at: stamp(-1) },
  { ...base, id: `${U}02`, project_id: `${U}a3`, title: 'QA settings screen on mobile — 320px breakpoint', due_date: iso(-1), priority: true, position: 2000, created_at: stamp(0), last_touched_at: stamp(0) },
  { ...base, id: `${U}03`, project_id: null, title: 'Redesign the empty state for search results', due_date: iso(0), priority: null, position: 3000, created_at: stamp(-2), last_touched_at: stamp(-2) },
  // a future due date holds the clock: touched two weeks ago, still fresh
  { ...base, id: `${U}04`, project_id: `${U}a2`, title: 'Spacing pass on the nav PR', due_date: iso(2), priority: false, position: 4000, created_at: stamp(-14), last_touched_at: stamp(-14), notes: 'Check the 8px grid on the dropdown.' },
  // stale (4d)
  { ...base, id: `${U}05`, project_id: `${U}a1`, title: 'Write alt text for the illustration set', due_date: null, priority: null, position: 5000, created_at: stamp(-4), last_touched_at: stamp(-4) },
  // rotting (9d) — roast on hover
  { ...base, id: `${U}06`, project_id: null, title: 'Ask engineering about the focus ring token', due_date: null, priority: null, position: 6000, created_at: stamp(-9), last_touched_at: stamp(-9) },
  // dying (31d) — roast always on, and in the sweep queue
  { ...base, id: `${U}08`, project_id: `${U}a1`, title: 'Chase the legal copy for the signup screen', due_date: iso(-20), priority: true, position: 8000, created_at: stamp(-31), last_touched_at: stamp(-31) },
  // dying (19d)
  { ...base, id: `${U}09`, project_id: `${U}a2`, title: 'Document the icon grid', due_date: null, priority: null, position: 9000, created_at: stamp(-19), last_touched_at: stamp(-19) },
  // the done record, across three weeks
  { ...base, id: `${U}07`, project_id: `${U}a2`, title: 'Deprecate the old badge component', due_date: null, priority: null, position: 7000, created_at: stamp(-40), last_touched_at: stamp(-33), completed_at: stamp(-2) },
  { ...base, id: `${U}10`, project_id: `${U}a2`, title: 'Rename the spacing tokens', due_date: null, priority: null, position: 10_000, created_at: stamp(-30), last_touched_at: stamp(-22), completed_at: stamp(-9) },
  { ...base, id: `${U}11`, project_id: `${U}a1`, title: 'Ship the welcome email template', due_date: null, priority: null, position: 11_000, created_at: stamp(-45), last_touched_at: stamp(-30), completed_at: stamp(-17) },
  // the graveyard
  { ...base, id: `${U}12`, project_id: `${U}a3`, title: 'Build the confetti variant nobody asked for', due_date: null, priority: null, position: 12_000, created_at: stamp(-60), last_touched_at: stamp(-41), buried_at: stamp(-5) },
  { ...base, id: `${U}13`, project_id: null, title: 'Read the whole 90-page spec', due_date: null, priority: null, position: 13_000, created_at: stamp(-25), last_touched_at: stamp(-25), buried_at: stamp(-1) },
  // handed off — appears in the project cockpit, not the graveyard
  { ...base, id: `${U}14`, project_id: `${U}a1`, title: 'Localise the onboarding strings', due_date: null, priority: null, position: 14_000, created_at: stamp(-50), last_touched_at: stamp(-38), buried_at: stamp(-12), handed_off_to: 'Sara', handed_off_note: 'she has the glossary already', handed_off_at: stamp(-12) },
]

export default function DesignPreviewPage() {
  if (process.env.NODE_ENV === 'production') notFound()

  return (
    <Workspace
      initialTasks={tasks}
      initialProjects={projects}
      initialToday={todayISO()}
      email="you@yourcompany.com"
      userId={`${U}00`}
    />
  )
}
