-- Step C (accounts-and-pins, tasks 6.1 to 6.3): pin identity and content,
-- private notes, creation quotas and restricted areas.

-- Identity (Baseline 4.1): one durable row per pin, never deleted, no content.
create table public.pin_registry (
  pin_id uuid primary key,
  pin_kind text not null check (pin_kind in ('normal', 'favorite')),
  owner_id uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  admin_removed_at timestamptz,
  favorite_count int not null default 0 check (favorite_count >= 0)
);
alter table public.pin_registry enable row level security;
-- No API privileges: counts are served through RPCs.

create table public.pins (
  pin_id uuid primary key references public.pin_registry,
  owner_id uuid not null references auth.users on delete cascade,
  pin_type text not null check (pin_type in ('normal', 'favorite')),
  original_pin_id uuid references public.pin_registry,
  visibility text not null default 'private' check (visibility in ('private', 'public')),
  is_favorite boolean not null default false,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  location extensions.geography(Point, 4326) generated always as
    (extensions.st_setsrid(extensions.st_makepoint(longitude, latitude), 4326)::extensions.geography) stored,
  permit_required text not null check (permit_required in ('yes', 'no', 'unknown')),
  permit_info text check (char_length(permit_info) <= 500),
  description text check (char_length(description) <= 2000),
  pin_design_snapshot jsonb check (pin_design_snapshot is null or public.is_valid_pin_design(pin_design_snapshot)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((pin_type = 'normal' and original_pin_id is null and pin_design_snapshot is null)
      or (pin_type = 'favorite' and original_pin_id is not null
          and pin_design_snapshot is not null and visibility = 'private')),
  check (pin_type = 'normal' or is_favorite = false)
);
create unique index pins_one_copy_per_original on public.pins (owner_id, original_pin_id) where pin_type = 'favorite';
create index pins_location_gist on public.pins using gist (location);
create index pins_owner on public.pins (owner_id);
create index pins_original on public.pins (original_pin_id) where original_pin_id is not null;

-- Triggers ------------------------------------------------------------------------
-- The registry row must exist with the same kind and owner (created by the RPC).
-- On delete the registry keeps the identity: deleted_at is set.
create function private.pins_registry_sync()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if not exists (select 1 from public.pin_registry r
                   where r.pin_id = new.pin_id and r.pin_kind = new.pin_type
                     and r.owner_id = new.owner_id and r.deleted_at is null) then
      raise exception 'pin registry row missing' using errcode = '23503';
    end if;
    return new;
  end if;
  update public.pin_registry set deleted_at = coalesce(deleted_at, now()) where pin_id = old.pin_id;
  return old;
end $$;
create trigger pins_registry_sync_insert before insert on public.pins
  for each row execute function private.pins_registry_sync();
create trigger pins_registry_sync_delete after delete on public.pins
  for each row execute function private.pins_registry_sync();

-- favorite_count = number of active favourite copies of the original (Requirement 14.11).
create function private.pins_favorite_count()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' and new.pin_type = 'favorite' then
    update public.pin_registry set favorite_count = favorite_count + 1 where pin_id = new.original_pin_id;
  elsif tg_op = 'DELETE' and old.pin_type = 'favorite' then
    update public.pin_registry set favorite_count = greatest(favorite_count - 1, 0) where pin_id = old.original_pin_id;
  end if;
  return null;
end $$;
create trigger pins_favorite_count after insert or delete on public.pins
  for each row execute function private.pins_favorite_count();

-- Second layer behind column privileges (Requirements 2.14, 2.15): API roles
-- cannot change protected columns. RPCs run as the function owner.
create function private.pins_protect_columns()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated')
     and (new.pin_id is distinct from old.pin_id
       or new.owner_id is distinct from old.owner_id
       or new.pin_type is distinct from old.pin_type
       or new.original_pin_id is distinct from old.original_pin_id
       or new.visibility is distinct from old.visibility
       or new.is_favorite is distinct from old.is_favorite
       or new.pin_design_snapshot is distinct from old.pin_design_snapshot
       or new.created_at is distinct from old.created_at) then
    raise exception 'protected column' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger pins_protect_columns before update on public.pins
  for each row execute function private.pins_protect_columns();

create trigger pins_updated_at before update on public.pins
  for each row execute function private.touch_updated_at();

-- Private notes (Baseline 3.9, D-3): optional, empty allowed, max 5000 characters.
create table public.pin_private_notes (
  pin_id uuid primary key references public.pins on delete cascade,
  note text not null check (char_length(note) <= 5000),
  updated_at timestamptz not null default now()
);
create trigger pin_private_notes_updated_at before update on public.pin_private_notes
  for each row execute function private.touch_updated_at();

-- Quotas (Baseline 3.10, 6.1) ------------------------------------------------------
create table public.pin_activity_log (
  event_id bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete cascade,
  event_type text not null check (event_type in ('publish', 'create_private', 'create_favorite')),
  created_at timestamptz not null default now()
);
create index pin_activity_log_window on public.pin_activity_log (user_id, event_type, created_at);
alter table public.pin_activity_log enable row level security;
-- No API privileges.

-- Serialises quota checks per user, counts rolling windows and records the event.
create function private.consume_quota(p_uid uuid, p_event text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_day int; v_week int;
begin
  perform pg_advisory_xact_lock(hashtextextended('pin_quota:' || p_uid::text, 0));
  select count(*) filter (where created_at > now() - interval '24 hours'),
         count(*) filter (where created_at > now() - interval '7 days')
    into v_day, v_week
    from public.pin_activity_log
   where user_id = p_uid and event_type = p_event and created_at > now() - interval '7 days';
  if (p_event = 'publish' and (v_day >= 10 or v_week >= 40))
     or (p_event in ('create_private', 'create_favorite') and v_day >= 30) then
    perform private.raise_error('quota_exceeded');
  end if;
  insert into public.pin_activity_log (user_id, event_type) values (p_uid, p_event);
end $$;

select cron.schedule('purge-activity-log', '17 3 * * *',
  $$delete from public.pin_activity_log where created_at < now() - interval '30 days'$$);

-- Restricted areas (Baseline 3.12, 5.3, D-6) --------------------------------------
-- Loaded only by administrator-run migrations from verified sources; may be empty.
create table public.restricted_zones (
  zone_id uuid primary key default gen_random_uuid(),
  name text not null,
  area extensions.geography(MultiPolygon, 4326) not null,
  rule text not null default 'no_publication' check (rule in ('no_publication')),
  source_url text not null check (btrim(source_url) <> ''),
  source_note text,
  valid_from timestamptz,
  valid_to timestamptz,
  created_at timestamptz not null default now(),
  check (valid_to is null or valid_from is null or valid_to > valid_from)
);
create index restricted_zones_area on public.restricted_zones using gist (area);
alter table public.restricted_zones enable row level security;
create policy restricted_zones_read on public.restricted_zones for select to anon, authenticated using (true);
grant select on public.restricted_zones to anon, authenticated;

-- Applies to every write path, including direct latitude/longitude updates.
create function private.pins_restricted_zone()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.visibility = 'public'
     and (tg_op = 'INSERT' or old.visibility <> 'public'
          or new.latitude is distinct from old.latitude or new.longitude is distinct from old.longitude)
     and exists (
       select 1 from public.restricted_zones z
        where z.rule = 'no_publication'
          and (z.valid_from is null or z.valid_from <= now())
          and (z.valid_to is null or z.valid_to > now())
          and extensions.st_intersects(z.area,
                extensions.st_setsrid(extensions.st_makepoint(new.longitude, new.latitude), 4326)::extensions.geography)) then
    perform private.raise_error('restricted_area');
  end if;
  return new;
end $$;
create trigger pins_restricted_zone before insert or update on public.pins
  for each row execute function private.pins_restricted_zone();

-- Ownership helper for policies on child tables (pins.owner_id is not
-- selectable by API roles). Reveals only whether the caller owns a pin.
create function public.is_own_pin(p_pin_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.pins p where p.pin_id = p_pin_id and p.owner_id = auth.uid())
$$;
revoke execute on function public.is_own_pin(uuid) from public, anon, authenticated;
grant execute on function public.is_own_pin(uuid) to authenticated;

-- RLS and privileges for pins (Baseline 5.2) --------------------------------------
alter table public.pins enable row level security;
create policy pins_public_read on public.pins for select to anon, authenticated
  using (visibility = 'public' and pin_type = 'normal');
create policy pins_own_read on public.pins for select to authenticated
  using (owner_id = (select auth.uid()));
create policy pins_own_update on public.pins for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

grant select (pin_id, pin_type, original_pin_id, visibility, is_favorite, name, latitude, longitude,
              location, permit_required, permit_info, description, created_at, updated_at)
  on public.pins to anon, authenticated;
grant update (name, latitude, longitude, permit_required, permit_info, description) on public.pins to authenticated;

alter table public.pin_private_notes enable row level security;
create policy pin_private_notes_owner on public.pin_private_notes for all to authenticated
  using ((select public.is_own_pin(pin_id))) with check ((select public.is_own_pin(pin_id)));
grant select, insert, update, delete on public.pin_private_notes to authenticated;