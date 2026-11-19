-- Step E (accounts-and-pins, task 18.2): upload pipeline database functions
-- (Baseline 6.4 with D-40, design "Processing Lease and Retry", Requirement 17).
--
-- Not in this migration: the signed upload URL (the database cannot sign; the
-- caller creates it with the returned raw_path) and the process-upload Edge
-- Function (task 18.3).
--
-- images_forward_only needs no change: lease and token updates keep status
-- 'pending' (no status check applies) and pending -> active/failed is allowed.
--
-- Service-role functions return jsonb with a "result" key instead of raising,
-- so a refusal does not roll back what the function itself recorded and the
-- Edge Function can react (for example delete its own new file best-effort).
-- No Storage_Alert is raised here (late_write_refused belongs to the alert
-- tasks that add private.raise_storage_alert).
-- No upload quota exists in the spec (pin_activity_log has no upload event), so
-- request_upload consumes none; the 7-slot limit bounds reservations.

-- request_upload (Baseline 6.4 step 1) ----------------------------------------------
-- Reserves the lowest free slot for a new upload. Returns the image id, the slot
-- index and the raw path 'uploads-raw/{uid}/{image_id}' without bucket prefix.
create function public.request_upload(p_pin_id uuid, p_content_type text, p_byte_size bigint)
returns table (image_id uuid, sort_order smallint, raw_path text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_uid uuid := private.assert_user();
  v_owner uuid;
  v_slot int;
  v_image uuid := gen_random_uuid();
  v_raw text;
begin
  -- Lock the pin: serialises concurrent reservations for the same pin.
  select p.owner_id into v_owner
    from public.pins p
    join public.pin_registry r on r.pin_id = p.pin_id
   where p.pin_id = p_pin_id and r.deleted_at is null and r.admin_removed_at is null
     for update of p;
  if not found or v_owner <> v_uid then
    perform private.raise_error('not_owner');
  end if;
  if p_content_type is null or p_content_type not in ('image/jpeg', 'image/png', 'image/webp', 'image/heic') then
    raise exception 'invalid_content_type' using errcode = '22023';
  end if;
  if p_byte_size is null or p_byte_size <= 0 or p_byte_size > 10485760 then
    raise exception 'invalid_byte_size' using errcode = '22023';
  end if;
  select min(g) into v_slot from generate_series(0, 6) g
   where not exists (select 1 from public.pin_images s where s.pin_id = p_pin_id and s.sort_order = g);
  if v_slot is null then
    perform private.raise_error('image_limit_reached');
  end if;
  v_raw := v_uid::text || '/' || v_image::text;
  insert into public.images (image_id, uploader_id, uploaded_to_pin_id, raw_path, status, upload_window_ends_at)
  values (v_image, v_uid, p_pin_id, v_raw, 'pending', now() + interval '2 hours 5 minutes');
  insert into public.pin_images (pin_id, image_id, sort_order, slot_state)
  values (p_pin_id, v_image, v_slot, 'reserved');
  return query select v_image, v_slot::smallint, v_raw;
end $$;

-- claim_image_processing (service role; D-40) -----------------------------------------
-- Results: claimed, processing_in_progress, already_active, failed, not_found.
create function public.claim_image_processing(p_image_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_img public.images%rowtype;
  v_token uuid;
  v_lease timestamptz;
begin
  select * into v_img from public.images i where i.image_id = p_image_id for update;
  if not found then
    return jsonb_build_object('result', 'not_found');
  end if;
  if v_img.status = 'active' then
    return jsonb_build_object('result', 'already_active', 'image_id', p_image_id);
  end if;
  if v_img.status <> 'pending' then
    return jsonb_build_object('result', 'failed', 'status', v_img.status);
  end if;
  if v_img.processing_lease_until is not null and v_img.processing_lease_until > now() then
    return jsonb_build_object('result', 'processing_in_progress', 'image_id', p_image_id,
                              'lease_until', v_img.processing_lease_until);
  end if;
  -- Lease null or expired. The reserved slot must still exist.
  if not exists (select 1 from public.pin_images s where s.image_id = p_image_id and s.slot_state = 'reserved') then
    update public.images set status = 'failed' where image_id = p_image_id;
    perform private.enqueue_image_job(p_image_id, 'image_purge', 'processing_failed');
    return jsonb_build_object('result', 'failed', 'status', 'failed', 'reason', 'slot_gone');
  end if;
  v_token := gen_random_uuid();
  v_lease := now() + interval '3 minutes';
  update public.images set processing_token = v_token, processing_lease_until = v_lease
   where image_id = p_image_id;
  return jsonb_build_object('result', 'claimed', 'image_id', p_image_id, 'token', v_token,
                            'lease_until', v_lease, 'raw_path', v_img.raw_path,
                            'uploader_id', v_img.uploader_id);
end $$;

-- activate_image (service role) -------------------------------------------------------
-- Results: activated, already_active, slot_gone, refused, not_found.
-- Choice: tokens of earlier attempts are not stored (the images row holds only the
-- current token), so no artifact_cleanup jobs are enqueued here. Stray files of
-- earlier tokens are removed by the daily reconciler (Requirement 20.10).
create function public.activate_image(p_image_id uuid, p_token uuid, p_storage_path text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_img public.images%rowtype;
begin
  select * into v_img from public.images i where i.image_id = p_image_id for update;
  if not found then
    return jsonb_build_object('result', 'not_found');
  end if;
  if v_img.status = 'active' and v_img.storage_path is not distinct from p_storage_path then
    return jsonb_build_object('result', 'already_active', 'image_id', p_image_id);
  end if;
  if v_img.status <> 'pending'
     or p_token is null or v_img.processing_token is distinct from p_token
     or v_img.processing_lease_until is null or v_img.processing_lease_until <= now()
     or p_storage_path is distinct from p_image_id::text || '/' || p_token::text || '.webp' then
    return jsonb_build_object('result', 'refused', 'status', v_img.status);
  end if;
  if not exists (select 1 from public.pin_images s where s.image_id = p_image_id and s.slot_state = 'reserved') then
    update public.images set status = 'failed' where image_id = p_image_id;
    perform private.enqueue_image_job(p_image_id, 'image_purge', 'processing_failed');
    return jsonb_build_object('result', 'slot_gone');
  end if;
  perform set_config('fiskekartan.activating_image', p_image_id::text, true);
  update public.images set status = 'active', storage_path = p_storage_path where image_id = p_image_id;
  update public.pin_images set slot_state = 'active' where image_id = p_image_id and slot_state = 'reserved';
  perform set_config('fiskekartan.activating_image', '', true);
  perform private.enqueue_image_job(p_image_id, 'raw_cleanup', 'sanitized');
  return jsonb_build_object('result', 'activated', 'image_id', p_image_id);
end $$;

-- fail_image (service role): permanent processing errors ------------------------------
-- Results: failed, already_failed, refused, not_found.
create function public.fail_image(p_image_id uuid, p_token uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_img public.images%rowtype;
begin
  select * into v_img from public.images i where i.image_id = p_image_id for update;
  if not found then
    return jsonb_build_object('result', 'not_found');
  end if;
  if v_img.status = 'failed' then
    return jsonb_build_object('result', 'already_failed');
  end if;
  if v_img.status <> 'pending' or p_token is null or v_img.processing_token is distinct from p_token then
    return jsonb_build_object('result', 'refused', 'status', v_img.status);
  end if;
  update public.images set status = 'failed', processing_lease_until = now() where image_id = p_image_id;
  delete from public.pin_images where image_id = p_image_id;
  perform private.enqueue_image_job(p_image_id, 'image_purge', 'processing_failed');
  return jsonb_build_object('result', 'failed');
end $$;

-- release_image_processing (service role): transient errors ---------------------------
-- Ends the lease now, keeps status, reservation and token (so the old processor's
-- activate_image is refused); a retry claims a new token immediately.
-- An already expired lease is never extended. Results: released, no_op.
create function public.release_image_processing(p_image_id uuid, p_token uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_img public.images%rowtype;
begin
  select * into v_img from public.images i where i.image_id = p_image_id for update;
  if not found or v_img.status <> 'pending' or p_token is null
     or v_img.processing_token is distinct from p_token then
    return jsonb_build_object('result', 'no_op');
  end if;
  update public.images set processing_lease_until = least(coalesce(processing_lease_until, now()), now())
   where image_id = p_image_id;
  return jsonb_build_object('result', 'released');
end $$;

revoke execute on function public.request_upload(uuid, text, bigint) from public, anon, authenticated;
revoke execute on function public.claim_image_processing(uuid) from public, anon, authenticated;
revoke execute on function public.activate_image(uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public.fail_image(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.release_image_processing(uuid, uuid) from public, anon, authenticated;
grant execute on function public.request_upload(uuid, text, bigint) to authenticated;
grant execute on function public.claim_image_processing(uuid) to service_role;
grant execute on function public.activate_image(uuid, uuid, text) to service_role;
grant execute on function public.fail_image(uuid, uuid) to service_role;
grant execute on function public.release_image_processing(uuid, uuid) to service_role;
