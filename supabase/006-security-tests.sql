-- The six security tests the brief requires, plus the permission table.
--
-- This is not a migration. It proves the policies in 005 and leaves nothing
-- behind: everything happens inside one transaction that rolls back at the
-- end, including the three throwaway users.
--
-- How it works. Supabase's RLS reads two things from the session: the role,
-- and the JWT claims. Setting both by hand is exactly what a signed-in browser
-- does, so `impersonate()` below is a real test of the policies and not a
-- simulation of one. Running as the table owner would bypass RLS entirely and
-- quietly pass everything, which is the failure mode to avoid here.
--
-- Read the output: every row should say PASS.

begin;

create or replace function pg_temp.impersonate(p_user uuid)
returns void language plpgsql as $$
declare v_email text;
begin
  -- Order matters here, and getting it wrong is how this script failed the
  -- first time it ran: `set_config('role', ...)` takes effect immediately, so
  -- anything read afterwards is read as that role. auth.users is readable by
  -- the admin role and by nobody else — which is correct, and is the whole
  -- point — so the email has to be fetched before the switch, never after.
  --
  -- The reset on the way in matters too. This is called repeatedly, often
  -- while already impersonating somebody, and in that case the function would
  -- start out as `authenticated` and hit the same wall. session_user is
  -- unchanged by set_config('role', ...), so it always names the role the
  -- script started as and can always be returned to.
  perform set_config('role', session_user, true);

  select email into v_email from auth.users where id = p_user;
  if v_email is null then
    raise exception 'impersonate(): no auth.users row for %', p_user;
  end if;

  perform set_config('role', 'authenticated', true);
  perform set_config(
    'request.jwt.claims',
    json_build_object(
      'sub', p_user::text,
      'role', 'authenticated',
      'email', v_email
    )::text,
    true
  );
end $$;

create or replace function pg_temp.as_owner()
returns void language plpgsql as $$
begin
  -- session_user rather than a hardcoded 'postgres': it is whatever role the
  -- editor connected as, and set_config('role', ...) never changes it.
  perform set_config('role', session_user, true);
  perform set_config('request.jwt.claims', '', true);
end $$;

-- Counts rows the current identity can actually see.
create or replace function pg_temp.visible(p_sql text)
returns integer language plpgsql as $$
declare n integer;
begin
  execute p_sql into n;
  return n;
end $$;

create temporary table results (
  id      serial,
  area    text,
  check_  text,
  outcome text
);

-- The tests run as `authenticated`, and that role needs to reach this script's
-- own scaffolding while it does: it calls pg_temp.expect() to record a result,
-- and pg_temp.as_owner() to hand the role back, both without stepping out of
-- character first. A temp schema is owner-only by default, so without these
-- grants the first such call fails with "permission denied" — which looks like
-- a security finding and is nothing of the kind.
--
-- Nothing here touches an application table or a policy. It opens up a scratch
-- table of PASS/FAIL strings, and it is undone by the rollback at the end
-- along with everything else.
do $$
begin
  execute format(
    'grant usage on schema %I to authenticated',
    (select nspname from pg_namespace where oid = pg_my_temp_schema())
  );
end $$;

grant insert on table results to authenticated;
grant usage, select on sequence results_id_seq to authenticated;

create or replace function pg_temp.expect(p_area text, p_check text, p_ok boolean)
returns void language plpgsql as $$
begin
  insert into results (area, check_, outcome)
  values (p_area, p_check, case when p_ok then 'PASS' else '*** FAIL ***' end);
end $$;

-- Did a statement get refused? Several of these tests pass only when the
-- database says no, and "no" arrives as an exception.
create or replace function pg_temp.refused(p_sql text)
returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  return true;
end $$;

-- --- the cast --------------------------------------------------------------

do $$
declare
  a uuid := '00000000-0000-0000-0000-0000000000aa';
  b uuid := '00000000-0000-0000-0000-0000000000bb';
  c uuid := '00000000-0000-0000-0000-0000000000cc';
begin
  insert into auth.users (id, email, instance_id, aud, role)
  values (a, 'a@test.invalid', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
         (b, 'b@test.invalid', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
         (c, 'c@test.invalid', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated')
  on conflict (id) do nothing;
end $$;

-- --- the fixture -----------------------------------------------------------
-- A owns a shared list and invites B. C is unrelated. A and B each also keep
-- a private project, which is what tests 2 and 3 are about.

do $$
declare
  a uuid := '00000000-0000-0000-0000-0000000000aa';
  b uuid := '00000000-0000-0000-0000-0000000000bb';
  c uuid := '00000000-0000-0000-0000-0000000000cc';
  shared uuid;
  a_priv uuid;
  b_priv uuid;
  t_by_a uuid;
  t_by_b uuid;
begin
  -- Built as owner. The trigger adds A's owner membership for each project.
  insert into public.projects (user_id, name) values (a, 'IS - shared')   returning id into shared;
  insert into public.projects (user_id, name) values (a, 'A private')     returning id into a_priv;
  insert into public.projects (user_id, name) values (b, 'B private')     returning id into b_priv;

  insert into public.project_members (project_id, user_id, invited_email, role, status)
  values (shared, b, 'b@test.invalid', 'member', 'active');

  insert into public.tasks (user_id, created_by, project_id, title)
  values (a, a, shared, 'task A made in the shared list') returning id into t_by_a;

  insert into public.tasks (user_id, created_by, project_id, title)
  values (b, b, shared, 'task B made in the shared list') returning id into t_by_b;

  insert into public.tasks (user_id, created_by, project_id, title)
  values (a, a, a_priv, 'A private task');

  insert into public.tasks (user_id, created_by, project_id, title)
  values (b, b, b_priv, 'B private task');

  insert into public.task_notes (task_id, author_id, body)
  values (t_by_a, a, 'a note on the shared task');

  perform set_config('test.shared', shared::text, true);
  perform set_config('test.a_priv', a_priv::text, true);
  perform set_config('test.b_priv', b_priv::text, true);
  perform set_config('test.t_by_a', t_by_a::text, true);
  perform set_config('test.t_by_b', t_by_b::text, true);
end $$;

-- --- 1. C cannot see A's shared list, its tasks or its notes ---------------

do $$
declare
  c uuid := '00000000-0000-0000-0000-0000000000cc';
  shared uuid := current_setting('test.shared')::uuid;
begin
  perform pg_temp.impersonate(c);

  perform pg_temp.expect('1. outsider',
    'C cannot see the shared list',
    (select count(*) from public.projects where id = shared) = 0);

  perform pg_temp.expect('1. outsider',
    'C cannot see tasks in it',
    (select count(*) from public.tasks where project_id = shared) = 0);

  perform pg_temp.expect('1. outsider',
    'C cannot see notes on them',
    (select count(*) from public.task_notes) = 0);

  perform pg_temp.expect('1. outsider',
    'C cannot see who is on the list',
    (select count(*) from public.project_members where project_id = shared) = 0);

  perform pg_temp.as_owner();
end $$;

-- --- 2 and 3. Members cannot see each other's private projects -------------

do $$
declare
  a uuid := '00000000-0000-0000-0000-0000000000aa';
  b uuid := '00000000-0000-0000-0000-0000000000bb';
  a_priv uuid := current_setting('test.a_priv')::uuid;
  b_priv uuid := current_setting('test.b_priv')::uuid;
  n integer;
begin
  perform pg_temp.impersonate(b);
  perform pg_temp.expect('2. privacy',
    'B cannot see A''s private project',
    (select count(*) from public.projects where id = a_priv) = 0);
  perform pg_temp.expect('2. privacy',
    'B cannot see tasks in it',
    (select count(*) from public.tasks where project_id = a_priv) = 0);
  perform pg_temp.as_owner();

  perform pg_temp.impersonate(a);
  perform pg_temp.expect('3. privacy',
    'A cannot see B''s private project',
    (select count(*) from public.projects where id = b_priv) = 0);
  perform pg_temp.expect('3. privacy',
    'A cannot see tasks in it',
    (select count(*) from public.tasks where project_id = b_priv) = 0);

  -- The other half of the same coin: sharing has to actually work.
  perform pg_temp.expect('3. privacy',
    'A still sees both tasks in the shared list',
    (select count(*) from public.tasks
      where project_id = current_setting('test.shared')::uuid) = 2);

  -- Added after 007. That migration stops `user_id` from granting access to a
  -- task inside a project, so the only thing left holding a private task open
  -- to its author is the owner membership row 005 creates for every project.
  -- If that backfill ever misses one, a person silently loses their own work,
  -- and this is the check that says so.
  perform pg_temp.expect('3. privacy',
    'A can still see its own private tasks',
    (select count(*) from public.tasks where project_id = a_priv) = 1);
  with d as (
    update public.tasks set title = 'still mine'
     where project_id = a_priv returning 1)
  select count(*) into n from d;
  perform pg_temp.expect('3. privacy',
    'A can still edit its own private task', n = 1);
  perform pg_temp.as_owner();
end $$;

-- --- 4. B cannot edit, bury or delete-forever a task A created -------------
--
-- But B must still be able to tick it done, which is the line the permission
-- trigger is drawing. Both halves are checked, because a rule that refuses
-- everything would pass the first half and be wrong.

do $$
declare
  b uuid := '00000000-0000-0000-0000-0000000000bb';
  t_by_a uuid := current_setting('test.t_by_a')::uuid;
  t_by_b uuid := current_setting('test.t_by_b')::uuid;
  n integer;
begin
  perform pg_temp.impersonate(b);

  perform pg_temp.expect('4. member limits',
    'B cannot retitle a task A created',
    pg_temp.refused(format(
      'update public.tasks set title = ''hijacked'' where id = %L', t_by_a)));

  perform pg_temp.expect('4. member limits',
    'B cannot bury a task A created',
    pg_temp.refused(format(
      'update public.tasks set buried_at = now() where id = %L', t_by_a)));

  perform pg_temp.expect('4. member limits',
    'B cannot reschedule a task A created',
    pg_temp.refused(format(
      'update public.tasks set due_date = current_date where id = %L', t_by_a)));

  with d as (delete from public.tasks where id = t_by_a returning 1)
  select count(*) into n from d;
  perform pg_temp.expect('4. member limits',
    'B cannot delete forever a task A created', n = 0);

  perform pg_temp.expect('4. member limits',
    'B CAN tick a task A created',
    not pg_temp.refused(format(
      'update public.tasks set completed_at = now() where id = %L', t_by_a)));

  perform pg_temp.expect('4. member limits',
    'B CAN edit a task B created',
    not pg_temp.refused(format(
      'update public.tasks set title = ''b edits its own'' where id = %L', t_by_b)));

  perform pg_temp.expect('4. member limits',
    'B CAN add a note to A''s task',
    not pg_temp.refused(format(
      'insert into public.task_notes (task_id, author_id, body)
         values (%L, %L, ''b says hello'')', t_by_a, b)));

  perform pg_temp.as_owner();
end $$;

-- --- 5. B cannot invite, remove people, or rename the list -----------------

do $$
declare
  b uuid := '00000000-0000-0000-0000-0000000000bb';
  c uuid := '00000000-0000-0000-0000-0000000000cc';
  shared uuid := current_setting('test.shared')::uuid;
  n integer;
begin
  perform pg_temp.impersonate(b);

  perform pg_temp.expect('5. admin',
    'B cannot invite anyone',
    pg_temp.refused(format(
      'insert into public.project_members (project_id, invited_email, role, status)
         values (%L, ''c@test.invalid'', ''member'', ''pending'')', shared)));

  with d as (
    delete from public.project_members
     where project_id = shared and role = 'owner' returning 1)
  select count(*) into n from d;
  perform pg_temp.expect('5. admin',
    'B cannot remove the owner', n = 0);

  with d as (
    update public.projects set name = 'B took this'
     where id = shared returning 1)
  select count(*) into n from d;
  perform pg_temp.expect('5. admin',
    'B cannot rename the list', n = 0);

  with d as (delete from public.projects where id = shared returning 1)
  select count(*) into n from d;
  perform pg_temp.expect('5. admin',
    'B cannot delete the list', n = 0);

  with d as (
    update public.project_members set role = 'owner'
     where project_id = shared and user_id = b returning 1)
  select count(*) into n from d;
  perform pg_temp.expect('5. admin',
    'B cannot promote itself to owner', n = 0);

  perform pg_temp.as_owner();
end $$;

-- --- 6. After A removes B, B loses all access immediately ------------------

do $$
declare
  a uuid := '00000000-0000-0000-0000-0000000000aa';
  b uuid := '00000000-0000-0000-0000-0000000000bb';
  shared uuid := current_setting('test.shared')::uuid;
  t_by_b uuid := current_setting('test.t_by_b')::uuid;
  still_there integer;
begin
  -- A assigns B something first, so the unassign-on-removal rule has work.
  perform pg_temp.impersonate(a);
  update public.tasks set assignee_id = b where id = t_by_b;
  delete from public.project_members
   where project_id = shared and user_id = b;
  perform pg_temp.as_owner();

  select count(*) into still_there from public.tasks where id = t_by_b;
  perform pg_temp.expect('6. removal',
    'the task B created stays in the list',
    still_there = 1);

  perform pg_temp.expect('6. removal',
    'it is no longer assigned to B',
    (select assignee_id from public.tasks where id = t_by_b) is null);

  perform pg_temp.impersonate(b);

  perform pg_temp.expect('6. removal',
    'B can no longer see the list',
    (select count(*) from public.projects where id = shared) = 0);

  perform pg_temp.expect('6. removal',
    'B can no longer see its tasks, including its own',
    (select count(*) from public.tasks where project_id = shared) = 0);

  perform pg_temp.expect('6. removal',
    'B can no longer see its notes',
    (select count(*) from public.task_notes) = 0);

  perform pg_temp.expect('6. removal',
    'B can no longer write to it',
    pg_temp.refused(format(
      'insert into public.tasks (user_id, created_by, project_id, title)
         values (%L, %L, %L, ''sneaking back in'')', b, b, shared)));

  perform pg_temp.as_owner();
end $$;

-- --- 7. Claiming an invite -------------------------------------------------

do $$
declare
  a uuid := '00000000-0000-0000-0000-0000000000aa';
  c uuid := '00000000-0000-0000-0000-0000000000cc';
  shared uuid := current_setting('test.shared')::uuid;
begin
  perform pg_temp.impersonate(a);
  insert into public.project_members (project_id, invited_email, role, status)
  values (shared, 'C@Test.Invalid', 'member', 'pending');
  perform pg_temp.as_owner();

  perform pg_temp.impersonate(c);

  perform pg_temp.expect('7. invites',
    'a pending invite is invisible to the list until claimed',
    (select count(*) from public.projects where id = shared) = 0);

  perform pg_temp.expect('7. invites',
    'C can see the invite addressed to it',
    (select count(*) from public.project_members
      where project_id = shared and lower(invited_email) = 'c@test.invalid') = 1);

  perform pg_temp.expect('7. invites',
    'claiming it activates one membership, matching case-insensitively',
    public.claim_invites() = 1);

  perform pg_temp.expect('7. invites',
    'the list is now visible',
    (select count(*) from public.projects where id = shared) = 1);

  perform pg_temp.expect('7. invites',
    'claiming again does nothing',
    public.claim_invites() = 0);

  perform pg_temp.as_owner();
end $$;

-- --- 8. Assignment ---------------------------------------------------------

do $$
declare
  a uuid := '00000000-0000-0000-0000-0000000000aa';
  b uuid := '00000000-0000-0000-0000-0000000000bb';
  c uuid := '00000000-0000-0000-0000-0000000000cc';
  t_by_a uuid := current_setting('test.t_by_a')::uuid;
begin
  perform pg_temp.impersonate(a);

  perform pg_temp.expect('8. assigning',
    'A cannot assign to someone not on the list',
    pg_temp.refused(format(
      'update public.tasks set assignee_id = %L where id = %L', b, t_by_a)));

  perform pg_temp.expect('8. assigning',
    'A can assign to C, who is on it',
    not pg_temp.refused(format(
      'update public.tasks set assignee_id = %L where id = %L', c, t_by_a)));

  perform pg_temp.as_owner();

  perform pg_temp.impersonate(c);
  perform pg_temp.expect('8. assigning',
    'the assignee sees it',
    (select count(*) from public.tasks where id = t_by_a) = 1);
  perform pg_temp.as_owner();
end $$;

-- --- 9. The invitation shows once ------------------------------------------

do $$
declare
  a uuid := '00000000-0000-0000-0000-0000000000aa';
  c uuid := '00000000-0000-0000-0000-0000000000cc';
  shared uuid := current_setting('test.shared')::uuid;
  n integer;
begin
  perform pg_temp.impersonate(c);

  perform pg_temp.expect('9. invitation',
    'a new member has not been welcomed yet',
    (select welcomed_at from public.project_members
      where project_id = shared and user_id = c) is null);

  perform public.mark_list_welcomed(shared);

  perform pg_temp.expect('9. invitation',
    'seeing it records the timestamp',
    (select welcomed_at from public.project_members
      where project_id = shared and user_id = c) is not null);

  with d as (
    update public.project_members set welcomed_at = null
     where project_id = shared and user_id = c returning 1)
  select count(*) into n from d;
  perform pg_temp.expect('9. invitation',
    'a member cannot clear it to see the invitation again', n = 0);

  perform pg_temp.as_owner();

  perform pg_temp.impersonate(a);
  perform pg_temp.expect('9. invitation',
    'the owner is born welcomed, so never invites itself',
    (select welcomed_at from public.project_members
      where project_id = shared and user_id = a) is not null);
  perform pg_temp.as_owner();
end $$;

select area, check_, outcome from results order by id;

select case
  when exists (select 1 from results where outcome <> 'PASS')
    then '*** SOME CHECKS FAILED - see the table above ***'
  else 'all ' || (select count(*) from results)::text || ' checks passed'
end as verdict;

rollback;
