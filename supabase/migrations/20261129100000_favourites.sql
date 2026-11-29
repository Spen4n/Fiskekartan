-- FL3. No table rewrites, data migrations or changes to the image lifecycle.
-- Keep the existing snapshot writer, quota, uniqueness constraint and counter triggers.
create or replace function public.favorite_pin(p_original_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_user();
  v_orig public.pins%rowtype;
  v_design jsonb;
  v_copy uuid := gen_random_uuid();
  v_slot record;
begin
  -- Lock the content before copying it. Keep the author's availability stable
  -- until commit and serialize registry changes with the counter trigger.
  select p.* into v_orig from public.pins p
    join public.profiles pr on pr.user_id = p.owner_id
    join auth.users u on u.id = p.owner_id
   where p.pin_id = p_original_id and p.pin_type = 'normal'
     and (p.visibility = 'public' or p.owner_id = v_uid)
     and pr.deletion_requested_at is null and u.email_confirmed_at is not null and u.deleted_at is null
   for update of p for share of pr, u;
  if not found then
    raise exception 'pin_not_found' using errcode = 'P0002';
  end if;
  perform 1 from public.pin_registry r where r.pin_id = p_original_id
     and r.deleted_at is null and r.admin_removed_at is null for no key update;
  if not found then
    raise exception 'pin_not_found' using errcode = 'P0002';
  end if;
  if v_orig.owner_id = v_uid then
    perform private.raise_error('own_pin_use_toggle');
  end if;
  if exists (select 1 from public.pins c where c.owner_id = v_uid and c.original_pin_id = p_original_id and c.pin_type = 'favorite') then
    raise exception 'already_favorited' using errcode = '23505';
  end if;
  perform private.consume_quota(v_uid, 'create_favorite');
  select d.design_data into v_design from public.user_pin_designs d where d.user_id = v_orig.owner_id;

  insert into public.pin_registry (pin_id, pin_kind, owner_id) values (v_copy, 'favorite', v_uid);
  insert into public.pins (pin_id, owner_id, pin_type, original_pin_id, visibility, name, latitude, longitude,
                           permit_required, permit_info, description, pin_design_snapshot)
  values (v_copy, v_uid, 'favorite', p_original_id, 'private', v_orig.name, v_orig.latitude, v_orig.longitude,
          v_orig.permit_required, v_orig.permit_info, v_orig.description, v_design);
  insert into public.pin_species (pin_id, species_id, sort_order)
    select v_copy, s.species_id, s.sort_order from public.pin_species s where s.pin_id = p_original_id;

  -- Copy only active slots of active images, keeping sort order (Requirement 14.3).
  for v_slot in
    select s.image_id, s.sort_order from public.pin_images s
     where s.pin_id = p_original_id and s.slot_state = 'active' order by s.sort_order
  loop
    perform 1 from public.images i where i.image_id = v_slot.image_id and i.status = 'active' for share;
    if found then
      insert into public.pin_images (pin_id, image_id, sort_order, slot_state)
        values (v_copy, v_slot.image_id, v_slot.sort_order, 'active');
    end if;
  end loop;
  return v_copy;
end $$;

-- This personal flag is read through the owner's RPCs. A public spot does
-- not reveal whether its creator keeps it in their own favourites.
revoke select (is_favorite) on public.pins from anon, authenticated;

-- Returns only a saved id belonging to the current caller. Works with either
-- an original id or one's own copy, even after the original is gone.
create function public.get_my_favorite(p_pin_id uuid)
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_user();
begin
  return (select p.pin_id from public.pins p join public.pin_registry r using (pin_id)
           where p.owner_id = v_uid and r.admin_removed_at is null and r.deleted_at is null
             and ((p.pin_id = p_pin_id and (p.pin_type = 'favorite' or p.is_favorite))
               or (p.original_pin_id = p_pin_id and p.pin_type = 'favorite')));
end $$;

-- One page of one's collection, including self-favourites. Copy fields and
-- designs come from the saved row. The original is intentionally not joined.
create function public.list_my_favorites(p_after uuid default null, p_limit integer default 25)
returns table (pin_id uuid, name text, pin_type text, visibility text, latitude double precision,
               longitude double precision, design_data jsonb)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_user();
begin
  return query
    select p.pin_id, p.name, p.pin_type, p.visibility, p.latitude, p.longitude,
           case when p.pin_type = 'favorite' then p.pin_design_snapshot else d.design_data end
      from public.pins p join public.pin_registry r on r.pin_id = p.pin_id
      left join public.user_pin_designs d on p.pin_type = 'normal' and d.user_id = p.owner_id
     where p.owner_id = v_uid and (p.pin_type = 'favorite' or p.is_favorite)
       and r.admin_removed_at is null and r.deleted_at is null
       and (p_after is null or p.pin_id > p_after)
     order by p.pin_id limit least(greatest(coalesce(p_limit, 25), 1), 100);
end $$;

-- Accept a desired state under a row lock: double submits of a self-favourite
-- never toggle twice. Only the copy branch may call the established deletion RPC.
create function public.set_owned_favorite(p_pin_id uuid, p_saved boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_user();
  v_pin public.pins%rowtype;
begin
  if p_saved is null then raise exception 'invalid_state' using errcode = '22023'; end if;
  select p.* into v_pin from public.pins p where p.pin_id = p_pin_id and p.owner_id = v_uid for update;
  if not found then perform private.raise_error('not_owner'); end if;
  if v_pin.pin_type = 'favorite' then
    if p_saved then raise exception 'already_favorited' using errcode = '23505'; end if;
    perform public.delete_own_pin(p_pin_id);
  elsif v_pin.is_favorite is distinct from p_saved then
    perform public.toggle_own_favorite(p_pin_id);
  end if;
end $$;

revoke all on function public.get_my_favorite(uuid), public.list_my_favorites(uuid,integer),
  public.set_owned_favorite(uuid,boolean), public.favorite_pin(uuid) from public, anon, authenticated;
grant execute on function public.get_my_favorite(uuid), public.list_my_favorites(uuid,integer),
  public.set_owned_favorite(uuid,boolean), public.favorite_pin(uuid) to authenticated;
