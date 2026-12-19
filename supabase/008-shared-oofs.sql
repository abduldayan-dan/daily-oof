-- A shared oof is its own thing, not a project that happens to have company.
--
-- Until now "shared" was inferred: a project counted as shared once a second
-- person was active on it. That read well and cannot survive the new sidebar,
-- which has a fixed "shared oofs" section. A list you have just made and not
-- yet invited anybody to has exactly one member — you — so the inference puts
-- it under "projects", and it would jump sections the moment somebody
-- accepted. A thing should not change category because of what someone else
-- did.
--
-- So it becomes a property of the list, set when you make it.
--
-- Run once in the Supabase SQL editor, after 007. Safe to re-run.

begin;

alter table public.projects
  add column if not exists is_shared boolean not null default false;

-- Anything already shared under the old inference stays shared. A non-owner
-- membership row is the evidence: it means somebody was invited, whether or
-- not they have opened Oof yet.
update public.projects p
   set is_shared = true
 where p.is_shared = false
   and exists (
     select 1 from public.project_members m
      where m.project_id = p.id and m.role <> 'owner'
   );

-- --- the folder that wanted to be a list ------------------------------------
--
-- Dan has a sidebar folder named below, from the version of this feature that
-- had folders. It was being used as a shared list before there was one, so it
-- becomes one, owned by whoever made the folder.
--
-- This moves nothing. Projects filed in that folder stay exactly where they
-- are and keep their own tasks; the folder's name and its owner are all that
-- carry over. If you want those projects' tasks inside the new shared oof,
-- that is a separate decision and it is yours, not this migration's.
--
-- Idempotent: it does nothing if a list of that name already belongs to the
-- same person. To convert a different folder, change the name on the next
-- line and run it again.

do $$
declare
  target constant text := 'IS ft. Areej';
  g record;
begin
  for g in select user_id, name from public.project_groups where name = target
  loop
    if exists (
      select 1 from public.projects
       where user_id = g.user_id and name = g.name and is_shared
    ) then
      raise notice 'already converted: %', g.name;
      continue;
    end if;

    -- The owner membership row comes from the trigger 005 installed, so this
    -- insert is all it takes to make a list somebody owns.
    insert into public.projects (user_id, name, is_shared)
    values (g.user_id, g.name, true);

    raise notice 'converted folder to shared oof: %', g.name;
  end loop;
end $$;

commit;
