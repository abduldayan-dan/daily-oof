-- Shared lists: build brief v2.
-- Run once in the Supabase SQL editor, after 004. Safe to re-run.
--
-- This file changes the security model of the whole app, so read this part.
--
-- Until now every policy was `auth.uid() = user_id`: you see your rows and
-- nobody else's. A shared list means a task can be visible to someone who did
-- not create it, which replaces that one rule with a membership question —
-- "is this project one I belong to?" — asked on every row of tasks, notes and
-- events.
--
-- Three things make that harder than it sounds, and each is solved below.
--
-- 1. Recursion. A policy on `projects` has to consult `project_members`, and
--    the policy on `project_members` has to consult membership too. Postgres
--    re-enters the policy and errors. The membership question is therefore
--    answered by a `security definer` function, which runs as its owner with
--    RLS off, so nothing re-enters anything.
--
-- 2. Privilege escalation on invites. If a pending member could UPDATE their
--    own membership row to attach their user_id, they could set role='owner'
--    in the same statement and take over the list. There is no UPDATE policy
--    for members at all; claiming an invite goes through a function that
--    writes only the two columns it is allowed to.
--
-- 3. Column-level permission. A member may tick any task done but may only
--    edit one they created. RLS cannot express that: `with check` sees the new
--    row and never the old one, so it cannot tell which column moved. A
--    trigger compares the two.

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

-- All of it or none of it.
--
-- DDL is transactional in Postgres, so wrapping the whole migration means a
-- mistake anywhere leaves the database exactly as it was, rather than half
-- migrated with some tables created, some policies replaced, and no way to
-- tell which. If the editor has already opened a transaction this prints a
-- harmless warning about one being in progress; ignore it.
begin;

-- A personal sidebar folder. Each person files shared lists their own way, so
-- this is deliberately NOT on the project: Dan's "Interiors Source" grouping
-- is invisible to Areej, who may file the same list somewhere else entirely.
create table if not exists public.project_groups (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 80),
  position   double precision,
  created_at timestamptz not null default now()
);

create index if not exists project_groups_user_idx
  on public.project_groups (user_id, position);

-- Who is on a list, and how they got there.
--
-- user_id is null until the invite is claimed, because an invite is addressed
-- to an email that may not have signed in yet. invited_email is kept after
-- claiming as a record of what was typed.
create table if not exists public.project_members (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid not null references public.projects(id) on delete cascade,
  user_id       uuid references auth.users(id) on delete cascade,
  -- Non-empty on purpose: the select policy below matches a pending invite on
  -- this column against the caller's email claim, and an empty string would
  -- match anyone signed in without one.
  invited_email text not null check (char_length(invited_email) between 3 and 320),
  role          text not null default 'member' check (role in ('owner', 'member')),
  status        text not null default 'pending' check (status in ('pending', 'active')),
  -- The member's own sidebar folder for this list. Theirs, not the owner's.
  group_id      uuid references public.project_groups(id) on delete set null,
  last_seen_at  timestamptz,
  -- When this member was shown the invitation for this list. Null means they
  -- have not seen it yet, which is what makes it show exactly once.
  welcomed_at   timestamptz,
  created_at    timestamptz not null default now(),

  -- An active row must have somebody in it; a pending one must not.
  constraint members_active_has_user
    check ((status = 'active') = (user_id is not null))
);

-- One membership per person per list, and one invite per email per list.
create unique index if not exists project_members_user_uniq
  on public.project_members (project_id, user_id) where user_id is not null;
create unique index if not exists project_members_email_uniq
  on public.project_members (project_id, lower(invited_email));
create index if not exists project_members_user_lookup
  on public.project_members (user_id, status);
create index if not exists project_members_email_lookup
  on public.project_members (lower(invited_email), status);

-- A thread per task. Short, append-only in practice: you may delete your own
-- note but not rewrite it, so nobody's quoted words change under them.
create table if not exists public.task_notes (
  id         uuid primary key default gen_random_uuid(),
  task_id    uuid not null references public.tasks(id) on delete cascade,
  author_id  uuid not null references auth.users(id) on delete cascade,
  body       text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);

create index if not exists task_notes_task_idx
  on public.task_notes (task_id, created_at);

-- ---------------------------------------------------------------------------
-- 2. New columns
-- ---------------------------------------------------------------------------

alter table public.tasks
  add column if not exists created_by  uuid references auth.users(id) on delete set null,
  add column if not exists assignee_id uuid references auth.users(id) on delete set null;

-- created_by is the authority for "tasks they created". user_id keeps its
-- existing meaning untouched, so nothing that reads it today changes.
update public.tasks set created_by = user_id where created_by is null;

create index if not exists tasks_assignee_idx
  on public.tasks (assignee_id, completed_at) where assignee_id is not null;

-- Who did it, as opposed to whose recap it belongs in.
alter table public.task_events
  add column if not exists actor_id uuid references auth.users(id) on delete set null;

update public.task_events set actor_id = user_id where actor_id is null;

-- ---------------------------------------------------------------------------
-- 3. Every existing project gets its owner row
-- ---------------------------------------------------------------------------

insert into public.project_members (project_id, user_id, invited_email, role, status, welcomed_at)
select p.id, p.user_id, coalesce(u.email, p.user_id::text), 'owner', 'active', now()
  from public.projects p
  join auth.users u on u.id = p.user_id
 where not exists (
         select 1 from public.project_members m
          where m.project_id = p.id and m.user_id = p.user_id
       );

-- ---------------------------------------------------------------------------
-- 4. The membership question
--
-- security definer, so these run as the function owner with RLS bypassed.
-- That is what stops the policies below re-entering each other. search_path is
-- pinned: without it a caller could put a malicious `project_members` earlier
-- in their own search_path and have this function read that instead.
-- ---------------------------------------------------------------------------

create or replace function public.is_project_member(p_project uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.project_members m
     where m.project_id = p_project
       and m.user_id = auth.uid()
       and m.status = 'active'
  );
$$;

create or replace function public.is_project_owner(p_project uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.project_members m
     where m.project_id = p_project
       and m.user_id = auth.uid()
       and m.status = 'active'
       and m.role = 'owner'
  );
$$;

-- Can the signed-in user see this task at all? Used by notes and events so the
-- visibility rule is written once.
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
         t.user_id = auth.uid()
         or t.assignee_id = auth.uid()
         or (t.project_id is not null and public.is_project_member(t.project_id))
       )
  );
$$;

revoke all on function public.is_project_member(uuid) from public;
revoke all on function public.is_project_owner(uuid)  from public;
revoke all on function public.can_see_task(uuid)      from public;
grant execute on function public.is_project_member(uuid) to authenticated;
grant execute on function public.is_project_owner(uuid)  to authenticated;
grant execute on function public.can_see_task(uuid)      to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Claiming an invite
--
-- Called once after sign-in. Writes user_id and status and nothing else, which
-- is the whole reason it exists rather than an UPDATE policy: a policy that
-- let a member write their own row would also let them write `role`.
-- ---------------------------------------------------------------------------

create or replace function public.claim_invites()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  claimed integer;
  email   text;
begin
  if auth.uid() is null then
    return 0;
  end if;

  select u.email into email from auth.users u where u.id = auth.uid();
  if email is null then
    return 0;
  end if;

  update public.project_members m
     set user_id = auth.uid(),
         status  = 'active'
   where m.status = 'pending'
     and lower(m.invited_email) = lower(email)
     -- Someone already on the list by another invite keeps the row they have.
     and not exists (
           select 1 from public.project_members other
            where other.project_id = m.project_id
              and other.user_id = auth.uid()
         );

  get diagnostics claimed = row_count;
  return claimed;
end;
$$;

revoke all on function public.claim_invites() from public;
grant execute on function public.claim_invites() to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Policies
-- ---------------------------------------------------------------------------

alter table public.project_groups  enable row level security;
alter table public.project_members enable row level security;
alter table public.task_notes      enable row level security;

-- Groups are private furniture. Nobody else ever reads them.
drop policy if exists "own groups" on public.project_groups;
create policy "own groups" on public.project_groups
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- You can see the membership of a list you are on, and you can see an invite
-- addressed to you before you have claimed it — otherwise a pending invite
-- would be invisible to the only person it concerns.
drop policy if exists "see memberships"   on public.project_members;
drop policy if exists "owner invites"     on public.project_members;
drop policy if exists "owner edits"       on public.project_members;
drop policy if exists "owner removes"     on public.project_members;

create policy "see memberships" on public.project_members
  for select using (
    public.is_project_member(project_id)
    or user_id = auth.uid()
    or lower(invited_email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );

-- Only an owner adds people, and only as a member: `role = 'member'` in the
-- check is what stops an owner minting a second owner, which the brief puts
-- out of scope.
create policy "owner invites" on public.project_members
  for insert with check (
    public.is_project_owner(project_id) and role = 'member'
  );

create policy "owner edits" on public.project_members
  for update using (public.is_project_owner(project_id))
  with check (public.is_project_owner(project_id) and role = 'member');

create policy "owner removes" on public.project_members
  for delete using (
    -- An owner removes members. Nobody removes an owner, including itself:
    -- a list with no owner can never be administered again.
    public.is_project_owner(project_id) and role = 'member'
  );

-- A member may file a shared list in their own sidebar folder. That is the one
-- thing on their own row they are allowed to change, so it goes through a
-- function for the same reason claiming does.
create or replace function public.set_my_group(p_project uuid, p_group uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_group is not null and not exists (
       select 1 from public.project_groups g
        where g.id = p_group and g.user_id = auth.uid()
     ) then
    raise exception 'that group is not yours';
  end if;

  update public.project_members
     set group_id = p_group
   where project_id = p_project
     and user_id = auth.uid()
     and status = 'active';
end;
$$;

revoke all on function public.set_my_group(uuid, uuid) from public;
grant execute on function public.set_my_group(uuid, uuid) to authenticated;

-- Marks a list as read for the person looking at it. Same reasoning again.
create or replace function public.mark_list_seen(p_project uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.project_members
     set last_seen_at = now()
   where project_id = p_project
     and user_id = auth.uid()
     and status = 'active';
end;
$$;

revoke all on function public.mark_list_seen(uuid) from public;
grant execute on function public.mark_list_seen(uuid) to authenticated;

-- Records that this member has now been shown the invitation for this list.
-- Set by either button, by Esc and by clicking away, because all four mean the
-- same thing: they have seen it, and it should not come back.
create or replace function public.mark_list_welcomed(p_project uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.project_members
     set welcomed_at = now()
   where project_id = p_project
     and user_id = auth.uid()
     and status = 'active'
     and welcomed_at is null;
end;
$$;

revoke all on function public.mark_list_welcomed(uuid) from public;
grant execute on function public.mark_list_welcomed(uuid) to authenticated;

-- --- projects --------------------------------------------------------------
--
-- Replaces the single "own projects" policy. Split per command, because see
-- and rename are no longer the same permission.

drop policy if exists "own projects"    on public.projects;
drop policy if exists "see projects"    on public.projects;
drop policy if exists "make projects"   on public.projects;
drop policy if exists "owner renames"   on public.projects;
drop policy if exists "owner deletes"   on public.projects;

create policy "see projects" on public.projects
  for select using (auth.uid() = user_id or public.is_project_member(id));

create policy "make projects" on public.projects
  for insert with check (auth.uid() = user_id);

create policy "owner renames" on public.projects
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "owner deletes" on public.projects
  for delete using (auth.uid() = user_id);

-- --- tasks -----------------------------------------------------------------

drop policy if exists "own tasks"     on public.tasks;
drop policy if exists "see tasks"     on public.tasks;
drop policy if exists "make tasks"    on public.tasks;
drop policy if exists "change tasks"  on public.tasks;
drop policy if exists "remove tasks"  on public.tasks;

-- Yours, assigned to you, or in a list you are on. The assignee clause is what
-- makes "everything in one place" work: a shared task assigned to you stays
-- visible even though its project is not yours.
create policy "see tasks" on public.tasks
  for select using (
    auth.uid() = user_id
    or auth.uid() = assignee_id
    or (project_id is not null and public.is_project_member(project_id))
  );

create policy "make tasks" on public.tasks
  for insert with check (
    auth.uid() = user_id
    and auth.uid() = created_by
    and (project_id is null or public.is_project_member(project_id))
  );

-- Who may touch the row at all. Which columns they may move is the trigger's
-- job, below.
create policy "change tasks" on public.tasks
  for update using (
    auth.uid() = user_id
    or auth.uid() = assignee_id
    or (project_id is not null and public.is_project_member(project_id))
  ) with check (
    auth.uid() = user_id
    or auth.uid() = assignee_id
    or (project_id is not null and public.is_project_member(project_id))
  );

-- Delete forever: your own, or anything in a list you own.
create policy "remove tasks" on public.tasks
  for delete using (
    auth.uid() = created_by
    or auth.uid() = user_id
    or (project_id is not null and public.is_project_owner(project_id))
  );

-- --- task_notes ------------------------------------------------------------

drop policy if exists "see notes"    on public.task_notes;
drop policy if exists "write notes"  on public.task_notes;
drop policy if exists "delete notes" on public.task_notes;

create policy "see notes" on public.task_notes
  for select using (public.can_see_task(task_id));

create policy "write notes" on public.task_notes
  for insert with check (
    auth.uid() = author_id and public.can_see_task(task_id)
  );

create policy "delete notes" on public.task_notes
  for delete using (auth.uid() = author_id);

-- Nobody edits a note, including its author: a thread where the words can
-- change afterwards is not a record of anything.
revoke update on public.task_notes from authenticated;

-- --- task_events -----------------------------------------------------------

drop policy if exists "own task events" on public.task_events;
drop policy if exists "see task events" on public.task_events;
drop policy if exists "log task events" on public.task_events;

create policy "see task events" on public.task_events
  for select using (
    auth.uid() = user_id
    or auth.uid() = actor_id
    or (task_id is not null and public.can_see_task(task_id))
  );

create policy "log task events" on public.task_events
  for insert with check (
    auth.uid() = user_id and (actor_id is null or auth.uid() = actor_id)
  );

-- ---------------------------------------------------------------------------
-- 7. Column-level permission
--
-- From the brief: a member may mark any task done or reopen it, but may only
-- edit, reschedule or bury one they created.
--
-- RLS cannot say this. A `with check` expression is evaluated against the new
-- row only, so it can test what a column now holds but never whether this
-- statement is what moved it. The comparison needs OLD and NEW, which means a
-- trigger.
-- ---------------------------------------------------------------------------

create or replace function public.enforce_task_permissions()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  is_owner boolean;
begin
  -- No signed-in user means this is not a request from the app: a migration,
  -- the SQL editor, the service role. RLS is already bypassed in all three, so
  -- refusing here would only break admin work without protecting anything.
  if auth.uid() is null then
    return new;
  end if;

  -- The creator of a task, and the owner of its list, may change anything.
  if old.created_by = auth.uid() or old.user_id = auth.uid() then
    return new;
  end if;

  is_owner := old.project_id is not null and public.is_project_owner(old.project_id);
  if is_owner then
    return new;
  end if;

  -- Everybody else on the list is here. They get completed_at, and the
  -- bookkeeping that goes with having touched it.
  if new.title            is distinct from old.title
     or new.notes         is distinct from old.notes
     or new.due_date      is distinct from old.due_date
     or new.project_id    is distinct from old.project_id
     or new.priority      is distinct from old.priority
     or new.buried_at     is distinct from old.buried_at
     or new.handed_off_to is distinct from old.handed_off_to
     or new.created_by    is distinct from old.created_by
     or new.user_id       is distinct from old.user_id
  then
    raise exception 'only the person who created this task can change it'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

drop trigger if exists tasks_permissions on public.tasks;
create trigger tasks_permissions before update on public.tasks
  for each row execute function public.enforce_task_permissions();

-- Assigning. Kept out of the trigger above because it is allowed for everyone
-- on the list, and only to people who are also on it — an assignee who cannot
-- see the task would be a task that has vanished.
create or replace function public.check_assignee()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.assignee_id is null then
    return new;
  end if;

  if new.project_id is null then
    if new.assignee_id <> new.user_id then
      raise exception 'a task with no list can only be assigned to yourself'
        using errcode = 'check_violation';
    end if;
    return new;
  end if;

  if not exists (
       select 1 from public.project_members m
        where m.project_id = new.project_id
          and m.user_id = new.assignee_id
          and m.status = 'active'
     ) then
    raise exception 'that person is not on this list'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

drop trigger if exists tasks_assignee on public.tasks;
create trigger tasks_assignee before insert or update of assignee_id, project_id
  on public.tasks
  for each row execute function public.check_assignee();

-- Removing someone unassigns their tasks but leaves the tasks themselves,
-- which is what the brief asks for: their work stays, their claim on it does
-- not. Done here rather than in the app so it also holds for a direct API
-- call, and so a removal can never half-happen.
create or replace function public.release_removed_member()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if old.user_id is not null then
    update public.tasks
       set assignee_id = null
     where project_id = old.project_id
       and assignee_id = old.user_id;
  end if;
  return old;
end;
$$;

drop trigger if exists members_released on public.project_members;
create trigger members_released after delete on public.project_members
  for each row execute function public.release_removed_member();

-- Adding a note counts as touching the task, so rot resets for everyone.
create or replace function public.touch_task_on_note()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.tasks set last_touched_at = now() where id = new.task_id;
  return new;
end;
$$;

drop trigger if exists notes_touch on public.task_notes;
create trigger notes_touch after insert on public.task_notes
  for each row execute function public.touch_task_on_note();

-- ---------------------------------------------------------------------------
-- 8. Two things that have to be true before the app knows about any of this
--
-- This migration runs against a live site whose deployed code has never heard
-- of created_by, assignee_id or project_members. Both of the following exist
-- so that the running app keeps working between the migration and the deploy,
-- and so that neither fact can be missed later by code that forgets.
-- ---------------------------------------------------------------------------

-- Without this, every insert from the current app fails the moment the new
-- policy lands: it does not send created_by, so created_by is null, so
-- `auth.uid() = created_by` is null, so the check fails and nobody can add a
-- task until the deploy catches up.
create or replace function public.default_created_by()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.created_by is null then
    new.created_by := coalesce(auth.uid(), new.user_id);
  end if;
  return new;
end;
$$;

drop trigger if exists tasks_created_by on public.tasks;
create trigger tasks_created_by before insert on public.tasks
  for each row execute function public.default_created_by();

-- A project with no owner row cannot be shared, because is_project_owner()
-- reads that row. The backfill above fixed every existing project; this fixes
-- every future one, whether or not the app remembers to.
create or replace function public.add_owner_membership()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  owner_email text;
begin
  select u.email into owner_email from auth.users u where u.id = new.user_id;

  insert into public.project_members (project_id, user_id, invited_email, role, status, welcomed_at)
  values (new.id, new.user_id, coalesce(owner_email, new.user_id::text), 'owner', 'active', now())
  on conflict do nothing;

  return new;
end;
$$;

drop trigger if exists projects_owner_membership on public.projects;
create trigger projects_owner_membership after insert on public.projects
  for each row execute function public.add_owner_membership();

commit;

-- Now run 006-security-tests.sql. It creates three users, asserts the brief's
-- six security checks, prints a table and rolls the whole lot back. Every row
-- should say PASS.
