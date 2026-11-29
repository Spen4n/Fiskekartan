-- One transaction for an owner's edit. Existing pins, files and references need no backfill.
-- The receipt contains only the latest request digest and assigned image IDs for each edited pin.
create table private.pin_edit_receipts (
  pin_id uuid primary key references public.pins on delete cascade,
  edit_id uuid not null,
  digest bytea not null,
  saved_at timestamptz not null,
  image_ids uuid[] not null
);
revoke all on private.pin_edit_receipts from public, anon, authenticated;

-- Each pin gets a distinct version even when two writers start within the same
-- microsecond or two edits run in one SQL transaction. Other tables keep their trigger.
create function private.touch_pin_edit_version()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := greatest(clock_timestamp(), old.updated_at + interval '1 microsecond');
  return new;
end $$;
create or replace trigger pins_updated_at before update on public.pins
  for each row execute function private.touch_pin_edit_version();
revoke all on function private.touch_pin_edit_version() from public, anon, authenticated;

-- The owner may see how many slots are occupied, even if a favourite's origin is private.
-- An unavailable inherited slot exposes only its position, never an image ID or storage path.
create function public.list_pin_edit_photos(p_pin_id uuid)
returns table (sort_order smallint, image_id uuid, slot_state text)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_user();
begin
  if not exists (select 1 from public.pins p where p.pin_id = p_pin_id and p.owner_id = v_uid
                 and private.can_read_pin(p.pin_id)) then
    perform private.raise_error('not_owner');
  end if;
  return query
    select s.sort_order, case when s.readable then s.image_id end,
           case when s.readable then s.slot_state else 'unavailable' end
      from (select pi.*, pi.slot_state = 'reserved' or private.image_origin_readable(pi.image_id) as readable
              from public.pin_images pi where pi.pin_id = p_pin_id) s
     order by s.sort_order;
end $$;

-- A private upload can finish in another tab or after a lost response. Publishing waits
-- until such a reservation has been processed or explicitly removed. All reservations
-- and visibility changes already take the pin lock.
create function private.prevent_publish_during_upload()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.pin_images s where s.pin_id = new.pin_id and s.slot_state = 'reserved') then
    raise exception 'uploads_pending' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger pins_publish_pending before update of visibility on public.pins
  for each row when (old.visibility = 'private' and new.visibility = 'public')
  execute function private.prevent_publish_during_upload();

create function public.save_pin_edit(
  p_pin_id uuid, p_edit_id uuid, p_expected_updated_at timestamptz, p_visibility text,
  p_changes jsonb default '{}', p_remove_images uuid[] default '{}',
  p_release_slots integer[] default '{}', p_photo_sizes integer[] default '{}'
) returns uuid[] language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_user();
  v_pin public.pins%rowtype;
  v_receipt private.pin_edit_receipts%rowtype;
  v_digest bytea;
  v_image uuid;
  v_ids uuid[] := '{}';
  v_slot integer;
  v_size integer;
  v_species integer[];
begin
  select p.* into v_pin from public.pins p join public.pin_registry r using (pin_id)
   where p.pin_id = p_pin_id and r.admin_removed_at is null and r.deleted_at is null for update of p;
  if not found or v_pin.owner_id <> v_uid then perform private.raise_error('not_owner'); end if;
  if p_edit_id is null or p_expected_updated_at is null or p_visibility is null
     or p_visibility not in ('public', 'private') or jsonb_typeof(p_changes) is distinct from 'object'
     or p_remove_images is null or p_release_slots is null or p_photo_sizes is null
     or cardinality(p_remove_images) + cardinality(p_release_slots) > 7 or cardinality(p_photo_sizes) > 7 then
    raise exception 'invalid_edit' using errcode = '22023';
  end if;
  if (p_changes - array['name','permit_required','permit_info','description','note','species']) <> '{}'
     or exists (select 1 from jsonb_each(p_changes) f
                 where case when f.key = 'species' then jsonb_typeof(f.value) <> 'array'
                            when f.key in ('name','permit_required') then jsonb_typeof(f.value) <> 'string'
                            else jsonb_typeof(f.value) not in ('string','null') end) then
    raise exception 'invalid_edit' using errcode = '22023';
  end if;
  v_digest := sha256(convert_to(jsonb_build_array(extract(epoch from p_expected_updated_at), p_visibility,
    p_changes, p_remove_images, p_release_slots, p_photo_sizes)::text, 'UTF8'));
  select * into v_receipt from private.pin_edit_receipts where pin_id = p_pin_id;
  if v_receipt.edit_id = p_edit_id then
    if v_receipt.digest <> v_digest or v_receipt.saved_at <> v_pin.updated_at then
      raise exception 'edit_conflict' using errcode = 'P0001';
    end if;
    return v_receipt.image_ids;
  end if;
  if v_pin.updated_at <> p_expected_updated_at then raise exception 'edit_conflict' using errcode = 'P0001'; end if;

  -- Recheck the hidden origin under a shared lock. If it became readable since the
  -- editor opened, the user must review the actual photo before removing it.
  if cardinality(p_release_slots) > 0 then
    if v_pin.pin_type <> 'favorite' then raise exception 'invalid_edit' using errcode = '22023'; end if;
    perform 1 from public.pins p where p.pin_id = v_pin.original_pin_id for share;
    foreach v_slot in array p_release_slots loop
      select s.image_id into v_image from public.pin_images s join public.images i using (image_id)
       where s.pin_id = p_pin_id and s.sort_order = v_slot and s.slot_state = 'active'
         and i.uploaded_to_pin_id = v_pin.original_pin_id and not private.image_origin_readable(i.image_id);
      if not found then raise exception 'edit_conflict' using errcode = 'P0001'; end if;
      perform public.remove_image_from_pin(p_pin_id, v_image);
    end loop;
  end if;
  foreach v_image in array p_remove_images loop
    perform public.remove_image_from_pin(p_pin_id, v_image);
  end loop;
  if v_pin.visibility <> p_visibility then
    perform public.set_pin_visibility(p_pin_id, p_visibility);
  end if;

  -- Updating the pin also advances updated_at for note/species/photo-only edits.
  update public.pins set
    name = coalesce(btrim(p_changes->>'name'), name),
    permit_required = coalesce(p_changes->>'permit_required', permit_required),
    permit_info = case when p_changes ? 'permit_info' then nullif(btrim(p_changes->>'permit_info'),'') else permit_info end,
    description = case when p_changes ? 'description' then nullif(btrim(p_changes->>'description'),'') else description end
    where pin_id = p_pin_id returning updated_at into v_pin.updated_at;
  if p_changes ? 'note' then
    if nullif(btrim(p_changes->>'note'),'') is null then
      delete from public.pin_private_notes where pin_id = p_pin_id;
    else
      insert into public.pin_private_notes(pin_id,note) values (p_pin_id,btrim(p_changes->>'note'))
        on conflict(pin_id) do update set note = excluded.note;
    end if;
  end if;
  if p_changes ? 'species' then
    select array(select value::integer from jsonb_array_elements_text(p_changes->'species') with ordinality
                 order by ordinality) into v_species;
    perform private.apply_pin_species(p_pin_id, v_species);
  end if;
  foreach v_size in array p_photo_sizes loop
    select t.image_id into v_image from public.request_upload(p_pin_id, 'image/jpeg', v_size) t;
    v_ids := array_append(v_ids, v_image);
  end loop;
  insert into private.pin_edit_receipts as r (pin_id,edit_id,digest,saved_at,image_ids)
    values (p_pin_id,p_edit_id,v_digest,v_pin.updated_at,v_ids)
    on conflict(pin_id) do update set edit_id = excluded.edit_id, digest = excluded.digest,
                                     saved_at = excluded.saved_at, image_ids = excluded.image_ids;
  return v_ids;
end $$;

-- Re-sign a specific live reservation for this pin. A retry never consumes another slot.
-- Keep cleanup's hold at least as long as the newly signed upload token can be used.
create function public.resume_pin_upload(p_pin_id uuid, p_image_id uuid)
returns table (image_id uuid, sort_order smallint, raw_path text)
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_user();
begin
  perform 1 from public.pins p where p.pin_id = p_pin_id and p.owner_id = v_uid
    and private.can_read_pin(p.pin_id) for update;
  if not found then perform private.raise_error('not_owner'); end if;
  return query
    update public.images i set upload_window_ends_at = greatest(i.upload_window_ends_at, clock_timestamp() + interval '2 hours 5 minutes')
      from public.pin_images s
     where i.image_id = p_image_id and i.uploader_id = v_uid and i.uploaded_to_pin_id = p_pin_id
       and i.status = 'pending' and s.image_id = i.image_id and s.pin_id = p_pin_id and s.slot_state = 'reserved'
       and i.created_at > now() - interval '3 hours'
    returning i.image_id, s.sort_order, i.raw_path;
  if not found then raise exception 'upload_unavailable' using errcode = 'P0002'; end if;
end $$;

-- Legacy clients cannot write public content piecemeal or move an existing pin.
revoke update (name, latitude, longitude, permit_required, permit_info, description) on public.pins from authenticated;
revoke execute on function public.set_pin_species(uuid, integer[]) from authenticated;
revoke all on function private.prevent_publish_during_upload() from public, anon, authenticated;
revoke all on function public.list_pin_edit_photos(uuid),
  public.save_pin_edit(uuid,uuid,timestamptz,text,jsonb,uuid[],integer[],integer[]),
  public.resume_pin_upload(uuid,uuid) from public, anon, authenticated;
grant execute on function public.list_pin_edit_photos(uuid),
  public.save_pin_edit(uuid,uuid,timestamptz,text,jsonb,uuid[],integer[],integer[]),
  public.resume_pin_upload(uuid,uuid) to authenticated;
