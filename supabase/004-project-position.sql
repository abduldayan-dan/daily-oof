-- A per-project manual order, separate from the global one.
-- Run once in the Supabase SQL editor. Safe to re-run.
--
-- Why a second column rather than reusing `position`:
--
-- `position` is one number per task, shared by every view that sorts by it.
-- With only that column, dragging a task inside a project also reorders it in
-- "all", and — worse — a project could not have its own default order, because
-- the single number cannot encode both "third in all" and "newest first here".
--
-- Null means "never arranged by hand in its project". A project whose tasks
-- are all null falls back to newest-created-first, which is the default and
-- stays the default until somebody drags something. The first drag fills in
-- every row of that project at once, so midpoint insertion has numbers on both
-- sides of the drop from then on.
--
-- A task created afterwards is null again and sorts to the top, which is the
-- same promise the default makes: the newest thing is the first thing.

alter table public.tasks
  add column if not exists project_position double precision;

create index if not exists tasks_project_position_idx
  on public.tasks (user_id, project_id, project_position);
