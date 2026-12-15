-- Daily Oof build brief v1, section 1: foundations.
--
-- Run once in the Supabase SQL editor. Safe to re-run: every statement guards
-- against already existing, and every backfill is restricted to rows that have
-- not been filled yet.
--
-- This file is deliberately ADDITIVE ONLY. Nothing here changes the shape of a
-- column the deployed app already reads or writes, so it can be run against
-- production before the matching code ships without breaking the live site.
-- The one change in the brief that is not additive — priority text -> boolean —
-- lives in 003-priority-boolean.sql and must be run WITH its code deploy.

-- ---------------------------------------------------------------------------
-- tasks: rot, the graveyard, and handing work to other people
-- ---------------------------------------------------------------------------

alter table public.tasks
  -- Rot is measured from this, not from updated_at. updated_at is bumped by a
  -- trigger on every write, including completing and burying, which would make
  -- a task look freshly tended the moment you gave up on it.
  add column if not exists last_touched_at timestamptz,
  -- Set means buried: the task is in the graveyard, out of every list, and
  -- recoverable. Deleting no longer removes a row; only the graveyard's
  -- "forever" confirm does that.
  add column if not exists buried_at       timestamptz,
  add column if not exists handed_off_to   text,
  add column if not exists handed_off_note text,
  add column if not exists handed_off_at   timestamptz;

-- Existing tasks have never been "touched" in the new sense, so seed them with
-- the day they were created. Without this every old task would read as
-- infinitely rotten, and the first visit after this ships would be a wall of
-- dying tasks.
update public.tasks
   set last_touched_at = created_at
 where last_touched_at is null;

alter table public.tasks
  alter column last_touched_at set default now();

-- A name is required when handing off, so a half-written handoff should not be
-- storable. Note and date may be absent.
alter table public.tasks
  drop constraint if exists tasks_handoff_needs_a_name;
alter table public.tasks
  add  constraint tasks_handoff_needs_a_name
  check (handed_off_at is null or handed_off_to is not null);

-- Every list query now filters on buried_at, and the sweep and rot meter read
-- last_touched_at, so both belong in the index rather than on the end of a scan.
create index if not exists tasks_live_idx
  on public.tasks (user_id, buried_at, completed_at, last_touched_at);

-- The graveyard is its own view, ordered by when things died.
create index if not exists tasks_buried_idx
  on public.tasks (user_id, buried_at desc)
  where buried_at is not null;

-- ---------------------------------------------------------------------------
-- projects: one editable line saying where the project actually stands
-- ---------------------------------------------------------------------------

alter table public.projects
  add column if not exists status_line       text
    check (status_line is null or char_length(status_line) <= 280),
  add column if not exists status_updated_at timestamptz;

-- ---------------------------------------------------------------------------
-- task_events: the record that feeds the kill count and Oof Wrapped
-- ---------------------------------------------------------------------------
--
-- Why a separate table rather than more columns on tasks: a task can be
-- completed, resurrected and completed again. Columns record the latest state;
-- this records what happened, which is what a monthly recap is made of.
--
-- task_id cascades. The only way to delete a task is the graveyard's explicit
-- "delete '<title>' forever" confirm, and forever should mean it leaves the
-- recap too, not linger there as an untitled count.

create table if not exists public.task_events (
  id         uuid primary key default gen_random_uuid(),
  task_id    uuid references public.tasks(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  type       text not null check (type in (
               'created', 'completed', 'buried',
               'resurrected', 'handed_off', 'kept', 'rescheduled'
             )),
  created_at timestamptz not null default now()
);

-- Wrapped asks "what happened in November", so the month comes first.
create index if not exists task_events_user_idx
  on public.task_events (user_id, created_at desc);

-- "How many times has this one task been resurrected" is the other direction.
create index if not exists task_events_task_idx
  on public.task_events (task_id, created_at);

-- RLS is the security boundary for this app, not application code. A new table
-- with no policy is readable by nobody and writable by nobody, which fails
-- closed — but an enabled table with no policy would silently break every
-- insert, so both halves go in together.
alter table public.task_events enable row level security;

drop policy if exists "own task events" on public.task_events;
create policy "own task events" on public.task_events
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Events are a record of what happened. Rewriting history would let a bad
-- client quietly inflate a kill count, so the only verbs are insert and read.
revoke update, delete on public.task_events from authenticated;

-- ---------------------------------------------------------------------------
-- Backfill the record from the history already in the tasks table
-- ---------------------------------------------------------------------------
--
-- Not asked for in the brief, but without it Wrapped and the kill count start
-- at zero and every task finished before today is invisible to them. Both
-- facts are already recorded on the row, so this invents nothing.
--
-- Guarded by a not-exists on the same (task, type) pair, so re-running this
-- file does not double-count.

insert into public.task_events (task_id, user_id, type, created_at)
select t.id, t.user_id, 'created', t.created_at
  from public.tasks t
 where not exists (
         select 1 from public.task_events e
          where e.task_id = t.id and e.type = 'created'
       );

insert into public.task_events (task_id, user_id, type, created_at)
select t.id, t.user_id, 'completed', t.completed_at
  from public.tasks t
 where t.completed_at is not null
   and not exists (
         select 1 from public.task_events e
          where e.task_id = t.id and e.type = 'completed'
       );
