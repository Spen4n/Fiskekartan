-- Step B (accounts-and-pins, tasks 4.5, 4.6, 4.9, 4.10): profiles, settings,
-- personal pin designs, the default design, the sign-up trigger and the
-- profile RPCs. Other users read profile data only through RPCs (D-34).

-- Pin design validation (Requirement 6, design "Pin Design JSON") ---------------
-- Same rules as src/pin-design/validatePinDesign.ts; both run on the shared fixtures.
create function public.is_valid_pin_design(p jsonb)
returns boolean
language sql
immutable
parallel safe
set search_path = ''
as $$
  select coalesce((
    jsonb_typeof(p) = 'object'
    and (select array_agg(k order by k) from jsonb_object_keys(p) k) = array['paletteVersion', 'schemaVersion', 'shapes']
    and p -> 'schemaVersion' = '1'::jsonb
    and p -> 'paletteVersion' = '1'::jsonb
    and jsonb_typeof(p -> 'shapes') = 'array'
    and jsonb_array_length(p -> 'shapes') between 1 and 3
    and (
      select bool_and(
        jsonb_typeof(s) = 'object'
        and (select array_agg(k order by k) from jsonb_object_keys(s) k)
            = array['color', 'gapAbove', 'rotX', 'rotY', 'shape', 'size']
        and jsonb_typeof(s -> 'shape') = 'string'
        and s ->> 'shape' in ('sphere', 'cube', 'cone', 'cylinder', 'pyramid', 'torus', 'capsule', 'octahedron', 'heart')
        and jsonb_typeof(s -> 'color') = 'number'
        and (s ->> 'color')::numeric = trunc((s ->> 'color')::numeric)
        and (s ->> 'color')::numeric between 0 and 47
        and jsonb_typeof(s -> 'size') = 'string'
        and s ->> 'size' in ('S', 'M', 'L')
        and jsonb_typeof(s -> 'rotX') = 'number'
        and (s ->> 'rotX')::numeric between 0 and 345
        and mod((s ->> 'rotX')::numeric, 15) = 0
        and jsonb_typeof(s -> 'rotY') = 'number'
        and (s ->> 'rotY')::numeric between 0 and 345
        and mod((s ->> 'rotY')::numeric, 15) = 0
        and jsonb_typeof(s -> 'gapAbove') = 'number'
        and (s ->> 'gapAbove')::numeric in (0, 1, 2)
      )
      from jsonb_array_elements(p -> 'shapes') s
    )
  ), false)
$$;

-- Used by CHECK constraints on tables the owner updates, so authenticated
-- needs EXECUTE. It only inspects its argument and reveals no data.
revoke execute on function public.is_valid_pin_design(jsonb) from public, anon, authenticated;
grant execute on function public.is_valid_pin_design(jsonb) to authenticated;

-- Tables (design "Accounts, Settings, Designs") -----------------------------
create table public.profiles (
  user_id uuid primary key references auth.users on delete cascade,
  username text not null check (username ~ '^[A-Za-z0-9_]{3,20}$'),
  created_at timestamptz not null default now(),
  username_changed_at timestamptz,
  deletion_requested_at timestamptz
  -- avatar_path removed (D-9, D-24, Requirement 4.11)
);
create unique index profiles_username_ci on public.profiles (lower(username));

create table public.user_settings (
  user_id uuid primary key references auth.users on delete cascade,
  default_pin_visibility text not null default 'private' check (default_pin_visibility in ('private', 'public')),
  map_style text not null default 'original' check (map_style in ('original', 'classic')),
  background_theme text not null default 'lake' check (background_theme in ('lake', 'deep_sea'))
);

create table public.user_pin_designs (
  user_id uuid primary key references auth.users on delete cascade,
  design_data jsonb not null check (public.is_valid_pin_design(design_data)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.pin_design_defaults (
  default_version int primary key,
  design_data jsonb not null check (public.is_valid_pin_design(design_data)),
  is_active boolean not null default false
);
create unique index pin_design_defaults_one_active on public.pin_design_defaults (is_active) where is_active;

-- Default version 1 "Flötet", all gaps 0 (D-21, Requirement 8.3).
insert into public.pin_design_defaults (default_version, design_data, is_active) values (1, '{
  "schemaVersion": 1, "paletteVersion": 1, "shapes": [
    {"shape": "cone",     "color": 0,  "size": "M", "rotX": 180, "rotY": 0, "gapAbove": 0},
    {"shape": "sphere",   "color": 9,  "size": "M", "rotX": 0,   "rotY": 0, "gapAbove": 0},
    {"shape": "cylinder", "color": 15, "size": "S", "rotX": 0,   "rotY": 0, "gapAbove": 0}
  ]}', true);

-- Keep updated_at current on design changes.
create function private.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
create trigger user_pin_designs_touch before update on public.user_pin_designs
  for each row execute function private.touch_updated_at();

-- RLS and privileges: owner reads own rows; settings and design are
-- updatable by the owner; profiles change only through change_username.
alter table public.profiles enable row level security;
alter table public.user_settings enable row level security;
alter table public.user_pin_designs enable row level security;
alter table public.pin_design_defaults enable row level security;

create policy profiles_own_select on public.profiles for select to authenticated
  using (user_id = (select auth.uid()));
create policy user_settings_own_select on public.user_settings for select to authenticated
  using (user_id = (select auth.uid()));
create policy user_settings_own_update on public.user_settings for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy user_pin_designs_own_select on public.user_pin_designs for select to authenticated
  using (user_id = (select auth.uid()));
create policy user_pin_designs_own_update on public.user_pin_designs for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

grant select on public.profiles to authenticated;
grant select on public.user_settings to authenticated;
grant update (default_pin_visibility, map_style, background_theme) on public.user_settings to authenticated;
grant select on public.user_pin_designs to authenticated;
grant update (design_data) on public.user_pin_designs to authenticated;
-- pin_design_defaults: no API privileges (read by the sign-up trigger only).

-- Unverified accounts get no session (email confirmation is required in
-- config.toml) and every RPC calls private.assert_user() as a second layer.

-- Sign-up (Requirements 3.1 to 3.5, 8.1) ----------------------------------------
-- Runs in the same transaction as the auth.users insert, so an invalid or
-- taken username aborts the registration and no partial account remains.
create function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_username text := new.raw_user_meta_data ->> 'username';
begin
  if v_username is null or v_username !~ '^[A-Za-z0-9_]{3,20}$' then
    perform private.raise_error('invalid_username');
  end if;
  if exists (select 1 from public.profiles p where lower(p.username) = lower(v_username)) then
    perform private.raise_error('username_taken');
  end if;
  insert into public.profiles (user_id, username) values (new.id, v_username);
  insert into public.user_settings (user_id) values (new.id);
  insert into public.user_pin_designs (user_id, design_data)
    select new.id, d.design_data from public.pin_design_defaults d where d.is_active;
  if not found then
    raise exception 'no active default pin design' using errcode = 'FK000';
  end if;
  return new;
exception
  when unique_violation then
    perform private.raise_error('username_taken');
    return null;
end
$$;
revoke execute on function private.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- change_username (Requirements 4.4 to 4.6) -----------------------------------
create function public.change_username(p_username text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.assert_user();
  v_last timestamptz;
begin
  if p_username is null or p_username !~ '^[A-Za-z0-9_]{3,20}$' then
    perform private.raise_error('invalid_username');
  end if;
  select p.username_changed_at into v_last from public.profiles p where p.user_id = v_uid for update;
  if v_last is not null and v_last > now() - interval '30 days' then
    perform private.raise_error('username_change_too_soon');
  end if;
  if exists (select 1 from public.profiles p where lower(p.username) = lower(p_username) and p.user_id <> v_uid) then
    perform private.raise_error('username_taken');
  end if;
  update public.profiles set username = p_username, username_changed_at = now() where user_id = v_uid;
exception
  when unique_violation then
    perform private.raise_error('username_taken');
end
$$;
revoke execute on function public.change_username(text) from public, anon, authenticated;
grant execute on function public.change_username(text) to authenticated;

-- get_public_profile (Requirements 4.7, 4.9, 4.10, 4.12, 8.9 to 8.11; D-17, D-34) ---
-- Exact case-insensitive key; one row or none; the same empty result for
-- unknown, unconfirmed, deletion-requested and malformed names.
create function public.get_public_profile(p_username text)
returns table (username text, design_data jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  select p.username, d.design_data
  from public.profiles p
  join auth.users u on u.id = p.user_id
  join public.user_pin_designs d on d.user_id = p.user_id
  where p_username ~ '^[A-Za-z0-9_]{3,20}$'
    and lower(p.username) = lower(p_username)
    and u.email_confirmed_at is not null
    and u.deleted_at is null
    and p.deletion_requested_at is null
  limit 1
$$;
revoke execute on function public.get_public_profile(text) from public, anon, authenticated;
grant execute on function public.get_public_profile(text) to anon, authenticated;