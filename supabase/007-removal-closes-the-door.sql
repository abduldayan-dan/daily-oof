-- A removed member kept the tasks they had written.
--
-- 006 found this, which is the first useful thing it has done. The brief's
-- rule 6 is that when A removes B, B loses all access immediately. B did lose
-- the list, the notes, and the ability to add anything. B did not lose the
-- tasks B had written in it, and could still read them, retitle them,
-- reschedule them, move them into a project of B's own, or delete them
-- outright, from a list B was no longer on.
--
-- The cause is one clause, repeated in four places:
--
--     auth.uid() = user_id
--
-- On a task that lives in a project, `user_id` is a leftover from before lists
-- could be shared, when owning a task and being allowed to see it were the
-- same statement. Sharing split those apart. The clause kept answering the old
-- question, and it answers it without ever looking at the project — so it
-- outlives membership, which is exactly what it must not do.
--
-- The fix is to let `user_id` speak only for a task that belongs to no
-- project. Once a task is in a project, membership of that project decides,
-- and nothing else does. That holds for private projects too: 005 gives every
-- project an owner membership row, backfilled for the ones that existed and
-- triggered for the ones since, so the author of a private task is a member of
-- the project it sits in and keeps every right they had.
--
-- Removal now takes effect by itself, as a consequence of the membership row
-- going away, rather than by a trigger remembering to tidy up after it.
--
-- Run once in the Supabase SQL editor, after 005. Safe to re-run.

begin;

-- --- tasks ------------------------------------------------------------------

drop policy if exists "see tasks"    on public.tasks;
drop policy if exists "change tasks" on public.tasks;
drop policy if exists "remove tasks" on public.tasks;

-- Yours when it is nobody else's business, assigned to you, or in a list you
-- are on. The assignee clause is what makes "everything in one place" work: a
-- shared task assigned to you stays visible even though its project is not
-- yours.
create policy "see tasks" on public.tasks
  for select using (
    auth.uid() = assignee_id
    or (project_id is null and auth.uid() = user_id)
    or (project_id is not null and public.is_project_member(project_id))
  );

-- Who may touch the row at all. Which columns they may move is still the
-- permission trigger's job, and that is unchanged.
create policy "change tasks" on public.tasks
  for update using (
    auth.uid() = assignee_id
    or (project_id is null and auth.uid() = user_id)
    or (project_id is not null and public.is_project_member(project_id))
  ) with check (
    auth.uid() = assignee_id
    or (project_id is null and auth.uid() = user_id)
    or (project_id is not null and public.is_project_member(project_id))
  );

-- Delete forever: a loose task of your own, something you wrote in a list you
-- are still on, or anything at all in a list you own.
create policy "remove tasks" on public.tasks
  for delete using (
    (project_id is null and (auth.uid() = created_by or auth.uid() = user_id))
    or (
      project_id is not null
      and (
        public.is_project_owner(project_id)
        or (
          public.is_project_member(project_id)
          and (auth.uid() = created_by or auth.uid() = user_id)
        )
      )
    )
  );

-- --- notes and events -------------------------------------------------------
--
-- Both hang off can_see_task(), which carried the same clause and so leaked
-- the same way: a removed member could still read the thread on a task they
-- had written, including replies added after they were removed.

create or replace function public.can_see_task(p_task uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.tasks t
     where t.id = p_task
       and (
         t.assignee_id = auth.uid()
         or (t.project_id is null and t.user_id = auth.uid())
         or (t.project_id is not null and public.is_project_member(t.project_id))
       )
  );
$$;
revoke all on function public.can_see_task(uuid) from public;
grant execute on function public.can_see_task(uuid) to authenticated;

commit;
