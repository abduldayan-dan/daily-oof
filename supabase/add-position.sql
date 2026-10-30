-- Manual ordering for drag and drop.
-- Run once in the Supabase SQL editor. Safe to re-run.
--
-- Why double precision rather than an integer rank: dropping a task between
-- two others becomes a midpoint, so one row is written instead of renumbering
-- everything below it. The app renumbers a view only if the gap between two
-- neighbours ever gets too small to split, which takes about fifty drops onto
-- the exact same seam.

alter table public.tasks
  add column if not exists position double precision;

-- Seed every existing task with the order it is already being displayed in, so
-- nothing appears to jump the first time this ships.
with ordered as (
  select
    id,
    row_number() over (
      partition by user_id
      order by
        (due_date is not null
          and due_date < current_date
          and completed_at is null) desc,   -- overdue first
        (due_date is null),                 -- dated before undated
        due_date asc,
        created_at desc                     -- newest undated first
    ) as rank
  from public.tasks
)
update public.tasks t
   set position = o.rank * 1000
  from ordered o
 where o.id = t.id
   and t.position is null;

create index if not exists tasks_position_idx
  on public.tasks (user_id, position);
