-- Step C (tasks 6.4, 6.9, 7.2): pin RPCs, species RPCs and the pin-based
-- profile RPCs. Every function follows the design's security checklist.

-- Placement validation hook (Requirement 9.12, 9.13). The 200 m water-proximity
-- check is deferred until after the MVP; this is the single place to add it.
create function private.validate_pin_placement(p_latitude double precision, p_longitude double precision)
returns void language plpgsql immutable set search_path = '' as $$
begin
  -- No proximity check in this version.
  return;
end $$;

-- Replaces the species of a pin; at most 15, approved only, order kept.
create function private.apply_pin_species(p_pin_id uuid, p_species int[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_list int[] := coalesce(p_species, '{}');
begin
  if cardinality(v_list) > 15 then
    raise exception 'too_many_species' using errcode = '22023';
  end if;
  if (select count(distinct x) from unnest(v_list) x) <> cardinality(v_list) then
    raise exception 'duplicate_species' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_list) x
             where not exists (select 1 from public.species s where s.species_id = x and s.status = 'approved')) then
    raise exception 'unknown_species' using errcode = '22023';
  end if;
  delete from public.pin_species where pin_id = p_pin_id;
  insert into public.pin_species (pin_id, species_id, sort_order)
    select p_pin_id, x, (o - 1)::smallint from unnest(v_list) with ordinality as t(x, o);
end $$;

-- create_pin (Requirements 9.1 to 9.5, 9.11, 10.1, 13.x)
create function public.create_pin(
  p_name text,
  p_latitude double precision,
  p_longitude double precision,
  p_permit_required text,
  p_permit_info text default null,
  p_description text default null,
  p_visibility text default null,
  p_species int[] default '{}',
  p_note text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_user();
  v_visibility text;
  v_pin uuid := gen_random_uuid();
begin
  select coalesce(p_visibility, s.default_pin_visibility) into v_visibility
    from public.user_settings s where s.user_id = v_uid;
  v_visibility := coalesce(v_visibility, p_visibility, 'private');
  if v_visibility not in ('private', 'public') then
    raise exception 'invalid_visibility' using errcode = '22023';
  end if;
  perform private.validate_pin_placement(p_latitude, p_longitude);
  perform private.consume_quota(v_uid, case v_visibility when 'public' then 'publish' else 'create_private' end);

  insert into public.pin_registry (pin_id, pin_kind, owner_id) values (v_pin, 'normal', v_uid);
  insert into public.pins (pin_id, owner_id, pin_type, visibility, name, latitude, longitude,
                           permit_required, permit_info, description)
  values (v_pin, v_uid, 'normal', v_visibility, btrim(p_name), p_latitude, p_longitude,
          p_permit_required, nullif(btrim(p_permit_info), ''), nullif(btrim(p_description), ''));
  perform private.apply_pin_species(v_pin, p_species);
  if p_note is not null then
    insert into public.pin_private_notes (pin_id, note) values (v_pin, p_note);
  end if;
  return v_pin;
end $$;

-- set_pin_visibility: the only path for visibility changes (Requirement 10.4).
create function public.set_pin_visibility(p_pin_id uuid, p_visibility text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_user();
  v_pin record;
begin
  if p_visibility is null or p_visibility not in ('private', 'public') then
    raise exception 'invalid_visibility' using errcode = '22023';
  end if;
  select p.owner_id, p.pin_type, p.visibility into v_pin from public.pins p where p.pin_id = p_pin_id for update;
  if not found or v_pin.owner_id <> v_uid or v_pin.pin_type <> 'normal' then
    perform private.raise_error('not_owner');
  end if;
  if v_pin.visibility = p_visibility then
    return;
  end if;
  if p_visibility = 'public' then
    perform private.consume_quota(v_uid, 'publish');
  end if;
  update public.pins set visibility = p_visibility where pin_id = p_pin_id;
end $$;

-- delete_own_pin, first version (Requirement 9.8). Deleting restores no quota.
-- Image references and "delete these photos everywhere" are added in step D/E.
create function public.delete_own_pin(p_pin_id uuid, p_delete_images_everywhere boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_user();
  v_owner uuid;
begin
  select p.owner_id into v_owner from public.pins p where p.pin_id = p_pin_id for update;
  if not found or v_owner <> v_uid then
    perform private.raise_error('not_owner');
  end if;
  delete from public.pins where pin_id = p_pin_id;
end $$;

-- set_pin_species (Requirement 12.5): owner of a normal pin or a favourite copy.
create function public.set_pin_species(p_pin_id uuid, p_species int[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_user();
  v_owner uuid;
begin
  select p.owner_id into v_owner from public.pins p where p.pin_id = p_pin_id for update;
  if not found or v_owner <> v_uid then
    perform private.raise_error('not_owner');
  end if;
  perform private.apply_pin_species(p_pin_id, p_species);
end $$;

-- search_species (Requirements 12.2 to 12.4, 12.8): prefix, case and accent insensitive.
create function public.search_species(p_query text, p_lang text default null)
returns table (species_id int, slug text, scientific_name text, name_sv text, name_en text)
language sql stable security definer set search_path = '' as $$
  with q as (
    select replace(replace(replace(private.normalize_alias(btrim(coalesce(p_query, ''))),
             '\', '\\'), '%', '\%'), '_', '\_') as prefix
  )
  select s.species_id, s.slug, s.scientific_name, s.name_sv, s.name_en
    from public.species s, q
   where s.status = 'approved'
     and q.prefix <> ''
     and exists (select 1 from public.species_aliases a
                  where a.species_id = s.species_id
                    and (p_lang is null or a.lang = p_lang)
                    and a.alias_norm like q.prefix || '%')
   order by s.name_sv, s.species_id
   limit 10
$$;

-- Pin-based profile RPCs (Profile Access Mechanism, D-34)
create function private.visitable_owner(p_username text)
returns uuid language sql stable security definer set search_path = '' as $$
  select p.user_id
    from public.profiles p join auth.users u on u.id = p.user_id
   where p_username ~ '^[A-Za-z0-9_]{3,20}$'
     and lower(p.username) = lower(p_username)
     and u.email_confirmed_at is not null and u.deleted_at is null
     and p.deletion_requested_at is null
$$;

create function public.get_profile_favorite_total(p_username text)
returns table (favorite_total int)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_owner uuid := private.visitable_owner(p_username);
begin
  if v_owner is null then
    return;
  end if;
  return query
    select coalesce(sum(r.favorite_count), 0)::int
      from public.pins p join public.pin_registry r on r.pin_id = p.pin_id
     where p.owner_id = v_owner and p.pin_type = 'normal' and p.visibility = 'public';
end $$;

create function public.list_profile_pins(p_username text, p_after_pin_id uuid default null, p_limit int default 50)
returns table (pin_id uuid, name text, latitude double precision, longitude double precision,
               created_at timestamptz, popularity int)
language sql stable security definer set search_path = '' as $$
  select p.pin_id, p.name, p.latitude, p.longitude, p.created_at, r.favorite_count
    from public.pins p join public.pin_registry r on r.pin_id = p.pin_id
   where p.owner_id = private.visitable_owner(p_username)
     and p.pin_type = 'normal' and p.visibility = 'public'
     and (p_after_pin_id is null or p.pin_id > p_after_pin_id)
   order by p.pin_id
   limit least(greatest(coalesce(p_limit, 50), 1), 50)
$$;

create function public.get_pin_owner_info(p_pin_ids uuid[])
returns table (pin_id uuid, owner_username text, design_data jsonb, is_own boolean)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
begin
  if cardinality(coalesce(p_pin_ids, '{}')) > 50 then
    raise exception 'too_many_ids' using errcode = '22023';
  end if;
  return query
    -- Public normal pins of visitable owners (and the caller's own normal pins):
    -- owner username and current design.
    select p.pin_id, pr.username, d.design_data, coalesce(p.owner_id = v_uid, false)
      from public.pins p
      join public.profiles pr on pr.user_id = p.owner_id
      join auth.users u on u.id = p.owner_id
      join public.user_pin_designs d on d.user_id = p.owner_id
     where p.pin_id = any (p_pin_ids)
       and p.pin_type = 'normal'
       and (p.visibility = 'public' or p.owner_id = v_uid)
       and u.email_confirmed_at is not null and pr.deletion_requested_at is null
    union all
    -- The caller's own favourite copies: the frozen snapshot, no username.
    select p.pin_id, null::text, p.pin_design_snapshot, true
      from public.pins p
     where p.pin_id = any (p_pin_ids) and p.pin_type = 'favorite' and p.owner_id = v_uid;
end $$;

-- Grants (explicit allow-list)
revoke execute on function public.create_pin(text, double precision, double precision, text, text, text, text, int[], text) from public, anon, authenticated;
revoke execute on function public.set_pin_visibility(uuid, text) from public, anon, authenticated;
revoke execute on function public.delete_own_pin(uuid, boolean) from public, anon, authenticated;
revoke execute on function public.set_pin_species(uuid, int[]) from public, anon, authenticated;
revoke execute on function public.search_species(text, text) from public, anon, authenticated;
revoke execute on function public.get_profile_favorite_total(text) from public, anon, authenticated;
revoke execute on function public.list_profile_pins(text, uuid, int) from public, anon, authenticated;
revoke execute on function public.get_pin_owner_info(uuid[]) from public, anon, authenticated;

grant execute on function public.create_pin(text, double precision, double precision, text, text, text, text, int[], text) to authenticated;
grant execute on function public.set_pin_visibility(uuid, text) to authenticated;
grant execute on function public.delete_own_pin(uuid, boolean) to authenticated;
grant execute on function public.set_pin_species(uuid, int[]) to authenticated;
grant execute on function public.search_species(text, text) to anon, authenticated;
grant execute on function public.get_profile_favorite_total(text) to anon, authenticated;
grant execute on function public.list_profile_pins(text, uuid, int) to anon, authenticated;
grant execute on function public.get_pin_owner_info(uuid[]) to anon, authenticated;