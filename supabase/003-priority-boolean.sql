-- Daily Oof build brief v1, section 1: priority becomes a boolean.
--
-- DO NOT RUN THIS AHEAD OF ITS CODE DEPLOY.
--
-- Unlike 002, this one changes the shape of a column the deployed app writes
-- to. The live site sends priority: 'high'; the moment this runs, that write
-- fails against a boolean column. Run it in the same sitting as the capture
-- rewrite that replaces the picker with "!", not before.
--
-- Safe to re-run.
--
-- Nothing is thrown away. The brief says priority is "a nullable boolean, set
-- only by ! in capture" and that there is no picker anywhere else, which means
-- the three-way high/medium/low distinction stops being expressible. Rather
-- than drop that information, the old column is kept alongside under a new
-- name. Once you are happy you will never want it back:
--
--     alter table public.tasks drop column priority_legacy;

do $$
begin
  -- Only convert once: after the first run, priority is already boolean and
  -- priority_legacy already holds the old text.
  if exists (
       select 1 from information_schema.columns
        where table_schema = 'public'
          and table_name   = 'tasks'
          and column_name  = 'priority'
          and data_type    = 'text'
     ) then

    alter table public.tasks rename column priority to priority_legacy;

    -- The check constraint travelled with the column on rename. It still reads
    -- correctly against priority_legacy, so it is left in place.

    alter table public.tasks add column priority boolean;

    -- Anything that had any priority at all becomes flagged. Collapsing three
    -- levels into one is the brief's intent, not an accident of the migration.
    update public.tasks
       set priority = true
     where priority_legacy is not null;

  end if;
end $$;

-- Priority rows lead the open list inside every rot stage, so they are worth an
-- index rather than a filter on a scan.
create index if not exists tasks_priority_idx
  on public.tasks (user_id, priority)
  where priority is true;
