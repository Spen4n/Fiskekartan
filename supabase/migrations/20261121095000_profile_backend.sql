-- Profile backend (mission M1; D-34, D-41 to D-46, D-49):
--  * pins.published_at = first time a Normal_Pin became public (D-49), set by a trigger so that
--    every write path (create_pin, set_pin_visibility, administrator SQL) follows the same rule;
--  * profile RPCs keyed by the stable user id (a uuid cannot be enumerated, D-34, D-46);
--  * own pin listing with filters, own and profile image listings.

-- 1. published_at -------------------------------------------------------------------
alter table public.pins add column published_at timestamptz;
alter table public.pins add constraint pins_copy_not_published check (pin_type = 'normal' or published_at is null);

-- Historical approximation for pins that are already public (trigger not created yet).
alter table public.pins disable trigger pins_updated_at;
update public.pins set published_at = created_at where pin_type = 'normal' and visibility = 'public';
alter table public.pins enable trigger pins_updated_at;

create function private.pins_set_published_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.pin_type = 'normal' and new.visibility = 'public' then
      new.published_at := now();
    else
      new.published_at := null;
    end if;
  elsif new.pin_type = 'normal' and new.visibility = 'public' and new.published_at is null then
    new.published_at := now();
  end if;
  return new;
end $$;
-- Name sorts after pins_protect_columns, so API roles are still rejected for direct changes.
create trigger pins_set_published_at before insert or update on public.pins
  for each row execute function private.pins_set_published_at();

create or replace function private.pins_protect_columns()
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
       or new.published_at is distinct from old.published_at
       or new.created_at is distinct from old.created_at) then
    raise exception 'protected column' using errcode = '42501';
  end if;
  return new;
end $$;

-- 2. Visitable owner by id ----------------------------------------------------------
create function private.visitable_owner(p_user_id uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select p.user_id
    from public.profiles p join auth.users u on u.id = p.user_id
   where p.user_id = p_user_id
     and u.email_confirmed_at is not null and u.deleted_at is null
     and p.deletion_requested_at is null
$$;
revoke execute on function private.visitable_owner(uuid) from public, anon, authenticated;

-- 3. Existing profile RPCs: stable ids -----------------------------------------------
-- get_public_profile also returns user_id (exact username key, still no enumeration).
drop function public.get_public_profile(text);
create function public.get_public_profile(p_username text)
returns table (username text, design_data jsonb, user_id uuid)
language sql stable security definer set search_path = '' as $$
  select p.username, d.design_data, p.user_id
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

-- Favourites received: sum over public Normal_Pins. favorite_count counts Favorite_Copies only,
-- so self-favourites (is_favorite) are never included.
drop function public.get_profile_favorite_total(text);
create function public.get_profile_favorite_total(p_user_id uuid)
returns table (favorite_total int)
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(r.favorite_count), 0)::int
    from public.pins p join public.pin_registry r on r.pin_id = p.pin_id
   where private.visitable_owner(p_user_id) is not null
     and p.owner_id = p_user_id and p.pin_type = 'normal' and p.visibility = 'public'
     and r.deleted_at is null and r.admin_removed_at is null
$$;
revoke execute on function public.get_profile_favorite_total(uuid) from public, anon, authenticated;
grant execute on function public.get_profile_favorite_total(uuid) to anon, authenticated;

-- Public Normal_Pins of a visitable owner. 'popular': favorite_count desc, published_at, pin_id
-- (use p_limit 3 for the top three; no keyset). 'published': published_at, pin_id with keyset
-- (p_after_published_at, p_after_pin_id). p_limit is clamped to 1..50.
drop function public.list_profile_pins(text, uuid, int);
create function public.list_profile_pins(p_user_id uuid, p_sort text default 'published', p_limit int default 50,
                                         p_after_published_at timestamptz default null, p_after_pin_id uuid default null)
returns table (pin_id uuid, name text, latitude double precision, longitude double precision,
               created_at timestamptz, published_at timestamptz, popularity int)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if p_sort is null or p_sort not in ('popular', 'published') then
    raise exception 'invalid_sort' using errcode = '22023';
  end if;
  return query
    select p.pin_id, p.name, p.latitude, p.longitude, p.created_at, p.published_at, r.favorite_count
      from public.pins p join public.pin_registry r on r.pin_id = p.pin_id
     where private.visitable_owner(p_user_id) is not null
       and p.owner_id = p_user_id and p.pin_type = 'normal' and p.visibility = 'public'
       and r.deleted_at is null and r.admin_removed_at is null
       and (p_sort = 'popular' or p_after_published_at is null
            or (p.published_at, p.pin_id) > (p_after_published_at, coalesce(p_after_pin_id, '00000000-0000-0000-0000-000000000000'::uuid)))
     order by (case when p_sort = 'popular' then r.favorite_count end) desc nulls last,
              p.published_at, p.pin_id
     limit least(greatest(coalesce(p_limit, 50), 1), 50);
end $$;
revoke execute on function public.list_profile_pins(uuid, text, int, timestamptz, uuid) from public, anon, authenticated;
grant execute on function public.list_profile_pins(uuid, text, int, timestamptz, uuid) to anon, authenticated;

-- get_pin_owner_info: adds owner_id, favorite_count and published_at. Rows exist only for pins the
-- caller may read (public Normal_Pins of visitable owners, own pins), so nothing new is enumerable.
-- favorite_count and published_at are null for Favorite_Copies.
drop function public.get_pin_owner_info(uuid[]);
create function public.get_pin_owner_info(p_pin_ids uuid[])
returns table (pin_id uuid, owner_username text, design_data jsonb, is_own boolean,
               owner_id uuid, favorite_count int, published_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
begin
  if cardinality(coalesce(p_pin_ids, '{}')) > 50 then
    raise exception 'too_many_ids' using errcode = '22023';
  end if;
  return query
    select p.pin_id, pr.username, d.design_data, coalesce(p.owner_id = v_uid, false),
           p.owner_id, r.favorite_count, p.published_at
      from public.pins p
      join public.pin_registry r on r.pin_id = p.pin_id
      join public.profiles pr on pr.user_id = p.owner_id
      join auth.users u on u.id = p.owner_id
      join public.user_pin_designs d on d.user_id = p.owner_id
     where p.pin_id = any (p_pin_ids)
       and p.pin_type = 'normal'
       and r.deleted_at is null and r.admin_removed_at is null
       and (p.visibility = 'public' or p.owner_id = v_uid)
       and u.email_confirmed_at is not null and pr.deletion_requested_at is null
    union all
    select p.pin_id, null::text, p.pin_design_snapshot, true, p.owner_id, null::int, null::timestamptz
      from public.pins p
     where p.pin_id = any (p_pin_ids) and p.pin_type = 'favorite' and p.owner_id = v_uid;
end $$;
revoke execute on function public.get_pin_owner_info(uuid[]) from public, anon, authenticated;
grant execute on function public.get_pin_owner_info(uuid[]) to anon, authenticated;

-- 4. Own pins -------------------------------------------------------------------------
-- Adds is_favorite, original_pin_id, favorite_count (Normal_Pins only), published_at and the
-- filters p_visibility ('all'|'private'|'public') and p_type ('all'|'normal'|'favorite').
-- Defaults keep the previous behaviour (all own pins, keyset by pin_id).
drop function public.list_own_pins(int, uuid);
create function public.list_own_pins(p_limit int default 200, p_after uuid default null,
                                     p_visibility text default 'all', p_type text default 'all')
returns table (pin_id uuid, pin_type text, visibility text, name text,
               latitude double precision, longitude double precision,
               permit_required text, created_at timestamptz,
               is_favorite boolean, original_pin_id uuid, favorite_count int, published_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_uid uuid := private.assert_user();
begin
  if p_visibility is null or p_visibility not in ('all', 'private', 'public')
     or p_type is null or p_type not in ('all', 'normal', 'favorite') then
    raise exception 'invalid_filter' using errcode = '22023';
  end if;
  return query
    select p.pin_id, p.pin_type, p.visibility, p.name, p.latitude, p.longitude, p.permit_required, p.created_at,
           p.is_favorite, p.original_pin_id,
           case when p.pin_type = 'normal' then r.favorite_count end, p.published_at
      from public.pins p
      join public.pin_registry r on r.pin_id = p.pin_id
     where p.owner_id = v_uid
       and r.deleted_at is null and r.admin_removed_at is null
       and (p_visibility = 'all' or p.visibility = p_visibility)
       and (p_type = 'all' or p.pin_type = p_type)
       and (p_after is null or p.pin_id > p_after)
     order by p.pin_id
     limit least(greatest(coalesce(p_limit, 200), 1), 500);
end $$;
revoke execute on function public.list_own_pins(int, uuid, text, text) from public, anon, authenticated;
grant execute on function public.list_own_pins(int, uuid, text, text) to authenticated;

-- 5. Images ---------------------------------------------------------------------------
-- Active images of the public Normal_Pins of a visitable owner. D-41/D-42: only images whose
-- original pin is readable by the caller (private.image_origin_readable). storage_path is not
-- secret; reading the file is still guarded by the Storage policy. Keyset (pin_id, sort_order).
create function public.list_profile_images(p_user_id uuid, p_after_pin_id uuid default null,
                                           p_after_sort_order int default null, p_limit int default 50)
returns table (image_id uuid, pin_id uuid, pin_name text, sort_order smallint, storage_path text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  return query
    select i.image_id, p.pin_id, p.name, s.sort_order, i.storage_path
      from public.pins p
      join public.pin_registry r on r.pin_id = p.pin_id
      join public.pin_images s on s.pin_id = p.pin_id and s.slot_state = 'active'
      join public.images i on i.image_id = s.image_id
     where private.visitable_owner(p_user_id) is not null
       and p.owner_id = p_user_id and p.pin_type = 'normal' and p.visibility = 'public'
       and r.deleted_at is null and r.admin_removed_at is null
       and i.status = 'active' and i.storage_path is not null
       and private.image_origin_readable(i.image_id)
       and (p_after_pin_id is null
            or (p.pin_id, s.sort_order::int) > (p_after_pin_id, coalesce(p_after_sort_order, -1)))
     order by p.pin_id, s.sort_order
     limit least(greatest(coalesce(p_limit, 50), 1), 50);
end $$;
revoke execute on function public.list_profile_images(uuid, uuid, int, int) from public, anon, authenticated;
grant execute on function public.list_profile_images(uuid, uuid, int, int) to anon, authenticated;

-- The caller's own images: own pins (private, public, Favorite_Copies). Copy images only while the
-- original is readable (D-42).
create function public.list_own_images(p_after_pin_id uuid default null, p_after_sort_order int default null,
                                       p_limit int default 50)
returns table (image_id uuid, pin_id uuid, pin_name text, pin_type text, sort_order smallint, storage_path text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_uid uuid := private.assert_user();
begin
  return query
    select i.image_id, p.pin_id, p.name, p.pin_type, s.sort_order, i.storage_path
      from public.pins p
      join public.pin_registry r on r.pin_id = p.pin_id
      join public.pin_images s on s.pin_id = p.pin_id and s.slot_state = 'active'
      join public.images i on i.image_id = s.image_id
     where p.owner_id = v_uid
       and r.deleted_at is null and r.admin_removed_at is null
       and i.status = 'active' and i.storage_path is not null
       and private.image_origin_readable(i.image_id)
       and (p_after_pin_id is null
            or (p.pin_id, s.sort_order::int) > (p_after_pin_id, coalesce(p_after_sort_order, -1)))
     order by p.pin_id, s.sort_order
     limit least(greatest(coalesce(p_limit, 50), 1), 50);
end $$;
revoke execute on function public.list_own_images(uuid, int, int) from public, anon, authenticated;
grant execute on function public.list_own_images(uuid, int, int) to authenticated;
