import { redirect } from 'next/navigation'

import { allowedDomains } from '@/lib/auth/allowed-domains'
import { todayISO } from '@/lib/dates'
import type {
  Project,
  ProjectGroup,
  ProjectMember,
  Task,
  TaskNote,
} from '@/lib/types'
import { createClient } from '@/lib/supabase/server'

import { Workspace } from './workspace'

export default async function Home() {
  const supabase = await createClient()

  const { data } = await supabase.auth.getClaims()
  if (!data?.claims) redirect('/login')

  // Turn any invite addressed to this person's email into a real membership.
  //
  // Done on every load rather than once in the auth callback, because an
  // invite is usually written after the person has already signed in: the
  // callback would only catch the rare case where Dan invited them first and
  // they had never opened Oof at all. It is one update that normally touches
  // no rows.
  //
  // Deliberately not awaited alongside the queries below — the membership has
  // to exist before the fetch, or the list it grants would be missing from
  // this render and appear only after a refresh.
  await supabase.rpc('claim_invites')

  // Fetched on the server so the list is painted on first load rather than
  // flashing empty. RLS scopes every query to this user; there is no filter
  // here by design, because a filter in application code would imply the
  // policy is not the real boundary.
  //
  // Which of these rows reach which view is a separate question, answered by
  // the scope in lib/sort.ts. Being allowed to see a task and that task
  // belonging in your today are not the same thing.
  const [tasks, projects, members, groups, notes] = await Promise.all([
    supabase
      .from('tasks')
      .select('*')
      // Manual order first; created_at only breaks ties for rows that predate
      // the position migration.
      .order('position', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: false }),
    supabase
      .from('projects')
      .select('*')
      .eq('archived', false)
      .order('created_at', { ascending: true }),
    supabase
      .from('project_members')
      .select('*')
      .order('created_at', { ascending: true }),
    supabase
      .from('project_groups')
      .select('*')
      .order('position', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: true }),
    // Every note on every task you can see. They are short and there are few
    // of them per task; the row count a thread adds is far smaller than the
    // task list it hangs off.
    supabase
      .from('task_notes')
      .select('*')
      .order('created_at', { ascending: true }),
  ])

  return (
    <Workspace
      initialTasks={(tasks.data as Task[]) ?? []}
      initialProjects={(projects.data as Project[]) ?? []}
      initialMembers={(members.data as ProjectMember[]) ?? []}
      initialGroups={(groups.data as ProjectGroup[]) ?? []}
      initialNotes={(notes.data as TaskNote[]) ?? []}
      /* Rot is rendered into this HTML, so the client's first paint has to
         agree with it about what day it is. See app/use-today.ts. */
      initialToday={todayISO()}
      email={(data.claims.email as string) ?? ''}
      /* Read on the server because ALLOWED_EMAIL_DOMAINS is not public. The
         invite form needs it to refuse an address that could never sign in,
         rather than writing a pending row nobody can ever claim. */
      allowedDomains={allowedDomains()}
      userId={data.claims.sub as string}
    />
  )
}
