-- Step A foundation (accounts-and-pins, task 2.3).
-- Extensions, the non-exposed private schema, deny-by-default privileges,
-- the admin role table and the shared assertion and error helpers.
-- Conventions for all later migrations: text + CHECK instead of enums,
-- uuid primary keys, PostGIS geography for locations, timestamptz.

-- Extensions -----------------------------------------------------------------
create extension if not exists postgis with schema extensions;
create extension if not exists unaccent with schema extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- Private schema: internal helpers, never exposed through the API -----------
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- Deny by default ---------------------------------------------------------------
-- Supabase grants anon/authenticated broad privileges on new objects in
-- public. Revoke them so every grant in later migrations is explicit.
alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke execute on functions from public, anon, authenticated;
alter default privileges for role postgres in schema private
  revoke execute on functions from public, anon, authenticated;
-- PostgreSQL grants EXECUTE on new functions to PUBLIC globally; schema-level
-- defaults cannot remove that, so revoke it for every function postgres creates.
alter default privileges for role postgres revoke execute on functions from public;

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;

-- Stable error codes (Requirement 2.13, design "Error Handling") -------------
-- The code is the exception message; the SQLSTATE uses the custom class FK.
create function private.raise_error(p_code text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_state text := case p_code
    when 'quota_exceeded'            then 'FK001'
    when 'not_owner'                 then 'FK002'
    when 'restricted_area'           then 'FK003'
    when 'image_unavailable'         then 'FK004'
    when 'image_limit_reached'       then 'FK005'
    when 'own_pin_use_toggle'        then 'FK006'
    when 'reauthentication_required' then 'FK007'
    when 'processing_in_progress'    then 'FK008'
    when 'batch_group_finalized'     then 'FK009'
    when 'invalid_ticket'            then 'FK010'
    when 'username_taken'            then 'FK011'
    when 'username_change_too_soon'  then 'FK012'
    when 'invalid_username'          then 'FK013'
  end;
begin
  if v_state is null then
    raise exception 'unknown error code' using errcode = 'FK000';
  end if;
  raise exception '%', p_code using errcode = v_state;
end
$$;

-- Administrators (Requirement 24, Baseline 4.5) -------------------------------
-- Granted only by the project owner through a migration or SQL; no API path.
create table public.admin_users (
  user_id    uuid primary key references auth.users on delete cascade,
  granted_at timestamptz not null default now(),
  granted_by text not null check (length(btrim(granted_by)) > 0),
  note       text
);
alter table public.admin_users enable row level security;
revoke all on public.admin_users from anon, authenticated;

-- Identity guards (Requirement 2.1, design "Function security checklist") -----
-- Returns the acting user. Rejects missing sessions and unconfirmed accounts
-- (an unverified account is treated like a Guest, Requirement 3.6).
create function private.assert_user()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if not exists (
    select 1 from auth.users u
    where u.id = v_uid and u.email_confirmed_at is not null and u.deleted_at is null
  ) then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  return v_uid;
end
$$;

-- Requires an admin row and an MFA session (aal2). Returns the admin id.
create function private.assert_admin()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.assert_user();
begin
  if not exists (select 1 from public.admin_users a where a.user_id = v_uid)
     or coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  return v_uid;
end
$$;

revoke execute on all functions in schema private from public, anon, authenticated;