-- Test helpers for pgTAP and the database property tests (task 2.4).
-- Committed on purpose (no rollback) so later test files can use them.
-- Local test database only; never part of supabase/migrations.
create extension if not exists pgtap with schema extensions;
create schema if not exists tests;
grant usage on schema tests to anon, authenticated;

-- Creates an auth user. Confirmed by default; pass false for an unverified account.
drop function if exists tests.create_user(text, boolean, jsonb);
-- Creates an auth user; the sign-up trigger creates the profile. A username is
-- generated unless p_username is given.
create or replace function tests.create_user(p_email text, p_confirmed boolean default true, p_username text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := gen_random_uuid();
  v_name text := coalesce(p_username, 'u_' || substr(md5(p_email || clock_timestamp()::text), 1, 16));
begin
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', p_email,
          extensions.crypt('test-password', extensions.gen_salt('bf')),
          case when p_confirmed then now() end,
          '{"provider":"email","providers":["email"]}', jsonb_build_object('username', v_name), now(), now());
  return v_id;
end
$$;

-- Grants admin rights the way the project owner does (SQL, not the API).
create or replace function tests.make_admin(p_uid uuid)
returns void
language sql
security definer
set search_path = ''
as $$ insert into public.admin_users (user_id, granted_by) values (p_uid, 'pgtap') $$;

-- Sets JWT claims for the current transaction without changing the role.
create or replace function tests.set_claims(p_uid uuid, p_aal text default 'aal1', p_role text default 'authenticated')
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', p_role, 'aal', p_aal)::text, true);
  perform set_config('request.jwt.claim.sub', coalesce(p_uid::text, ''), true);
end
$$;

-- Acts as a signed-in user (role authenticated) for the rest of the transaction.
create or replace function tests.authenticate_as(p_uid uuid, p_aal text default 'aal1')
returns void
language plpgsql
as $$
begin
  perform tests.set_claims(p_uid, p_aal);
  execute 'set local role authenticated';
end
$$;

-- Acts as a Guest (role anon, no user).
create or replace function tests.as_anon()
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'set local role anon';
end
$$;

-- Back to the test owner role with no claims.
create or replace function tests.clear_auth()
returns void
language plpgsql
as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
end
$$;

-- Adds an already processed (active) image to a pin, as the upload pipeline
-- of step E would. Runs as the test owner, bypassing RLS.
create or replace function tests.add_active_image(p_pin_id uuid, p_uploader uuid, p_sort_order int default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := gen_random_uuid();
  v_order int := coalesce(p_sort_order, (select coalesce(max(s.sort_order) + 1, 0) from public.pin_images s where s.pin_id = p_pin_id));
begin
  insert into public.images (image_id, uploader_id, uploaded_to_pin_id, storage_path, status, upload_window_ends_at)
  values (v_id, p_uploader, p_pin_id, v_id::text || '/' || gen_random_uuid()::text || '.webp', 'active', now());
  insert into public.pin_images (pin_id, image_id, sort_order, slot_state) values (p_pin_id, v_id, v_order, 'active');
  return v_id;
end
$$;

-- Adds a pending image with a reserved slot (an upload in progress).
create or replace function tests.add_pending_image(p_pin_id uuid, p_uploader uuid, p_sort_order int default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := gen_random_uuid();
  v_order int := coalesce(p_sort_order, (select coalesce(max(s.sort_order) + 1, 0) from public.pin_images s where s.pin_id = p_pin_id));
begin
  insert into public.images (image_id, uploader_id, uploaded_to_pin_id, raw_path, status, upload_window_ends_at)
  values (v_id, p_uploader, p_pin_id, p_uploader::text || '/' || v_id::text, 'pending', now() + interval '2 hours');
  insert into public.pin_images (pin_id, image_id, sort_order, slot_state) values (p_pin_id, v_id, v_order, 'reserved');
  return v_id;
end
$$;

create or replace function tests.edit_pin(p_pin uuid, p_changes jsonb)
returns uuid[] language sql security invoker set search_path = '' as $$
  select public.save_pin_edit(p_pin, gen_random_uuid(),
    (select updated_at from public.pins where pin_id = p_pin),
    (select visibility from public.pins where pin_id = p_pin), p_changes)
$$;

grant execute on all functions in schema tests to anon, authenticated;
-- Creating a fixture administrator is a job for the database test owner.
revoke all on function tests.make_admin(uuid) from public, anon, authenticated;

select plan(1);
select pass('test helpers installed');
select * from finish();