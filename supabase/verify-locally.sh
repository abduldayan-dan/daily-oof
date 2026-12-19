#!/usr/bin/env bash
#
# Run the migrations and the security tests against a throwaway Postgres on
# this machine, so nothing reaches the real database untested.
#
# This exists because the alternative was reading SQL carefully and being
# wrong three times in a row: two syntax errors that stopped the suite before
# it ran, and then, once it did run, a real hole in the policies that no
# amount of reading had found.
#
# Needs: brew install postgresql@16
# Usage: bash supabase/verify-locally.sh

set -euo pipefail

PGBIN=${PGBIN:-/opt/homebrew/opt/postgresql@16/bin}
export PATH="$PGBIN:$PATH"
export LC_ALL=C LANG=C   # without this the postmaster dies on macOS

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
D=${TMPDIR:-/tmp}/oof-pgtest
PORT=${PORT:-54399}

cleanup() { pg_ctl -D "$D/data" -m immediate stop >/dev/null 2>&1 || true; }
trap cleanup EXIT

rm -rf "$D"; mkdir -p "$D"
initdb -D "$D/data" -U postgres --locale=C --encoding=UTF8 >"$D/initdb.log" 2>&1
pg_ctl -D "$D/data" -o "-p $PORT -k $D -c listen_addresses=''" -l "$D/server.log" -w start >/dev/null

psql() { command psql -h "$D" -p "$PORT" -U postgres "$@"; }
psql -d postgres -q -c "create database oof;"

# Enough of Supabase to make the policies mean what they mean in production:
# the authenticated role, ordinary table grants on public (Supabase's default
# privileges — 002 deliberately revokes one of them), and auth.uid()/auth.jwt()
# reading the GUCs PostgREST sets per request.
psql -d oof -v ON_ERROR_STOP=1 -q <<'SQL'
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;
grant anon, authenticated, service_role to postgres;

create schema auth;
create table auth.users (
  id uuid primary key, email text, instance_id uuid, aud text, role text
);

create or replace function auth.uid() returns uuid language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid $$;

create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')
  )::jsonb $$;

create or replace function auth.email() returns text language sql stable as $$
  select auth.jwt() ->> 'email' $$;

grant usage on schema public, auth to anon, authenticated, service_role;
grant select on auth.users to service_role;   -- never to authenticated
alter default privileges in schema public grant all on tables    to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
SQL

for f in schema.sql 002-foundations.sql 003-priority-boolean.sql \
         004-project-position.sql 005-shared-lists.sql \
         007-removal-closes-the-door.sql 008-shared-oofs.sql; do
  psql -d oof -v ON_ERROR_STOP=1 -q -f "$HERE/$f" 2>&1 | grep -v "does not exist, skipping" || true
  echo "  applied $f"
done

echo
psql -d oof -q -f "$HERE/006-security-tests.sql"
