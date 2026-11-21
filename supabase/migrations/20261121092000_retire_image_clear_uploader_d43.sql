-- Task 30.3 (D-43; Requirement 19.15): private.retire_image clears images.uploader_id as soon as
-- the image is retired (status unreferenced, failed or blocked after the call).
--
-- Why this is safe
--   * Deletion does not need uploader_id: the worker uses images.raw_path (which holds the
--     uploader id inside the object name and is cleared by the worker after the raw object is
--     deleted) and the image id; the reconciler works on object names and image ids.
--   * Ownership checks (delete_image_everywhere, process-upload) happen before retirement.
--   * images_forward_only already allows setting uploader_id to null (it rejects only a change
--     to a non-null different value), which is also how deleting an account clears it.
--   * pin_images_rules reads uploader_id only for new reserved slots of a pending image.
-- Consequences
--   * A second delete_image_everywhere call by the former uploader now answers not_owner (the
--     cleared row is indistinguishable from someone else's image; no enumeration).
--   * An upload retired while in flight: process-upload's pre-check sees a null uploader and
--     answers not_owner instead of the failed result.
-- Images that fail without going through retire_image (fail_image, fail_abandoned_uploads,
-- claim/activate slot_gone) keep uploader_id until the tombstone purge (task 30.9).
--
-- TODO (step F): the administrator notification of Requirement 30 may need the uploader after
-- an administrator removal (blocked_reason 'admin'). When notifications exist, create the
-- notification inside the same transaction BEFORE this clearing, or skip the clearing for
-- reason 'admin' until it is delivered.
--
-- Otherwise identical to the version in 20261119011139_images_favorites.sql.
create or replace function private.retire_image(p_image_id uuid, p_mode text, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
begin
  select i.status into v_status from public.images i where i.image_id = p_image_id for update;
  if not found then
    return;
  end if;
  if p_mode = 'total' then
    if p_reason not in ('uploader', 'admin', 'privacy_request', 'account_deleted') then
      raise exception 'invalid blocked reason' using errcode = '22023';
    end if;
    delete from public.pin_images where image_id = p_image_id;
    if v_status in ('pending', 'active') then
      update public.images set status = 'blocked', blocked_reason = p_reason, blocked_at = now()
       where image_id = p_image_id;
      v_status := 'blocked';
    end if;
  elsif p_mode = 'reference' then
    if not exists (select 1 from public.pin_images s where s.image_id = p_image_id) then
      if v_status = 'active' then
        update public.images set status = 'unreferenced' where image_id = p_image_id;
        v_status := 'unreferenced';
      elsif v_status = 'pending' then
        update public.images set status = 'failed', processing_lease_until = null where image_id = p_image_id;
        v_status := 'failed';
      end if;
    end if;
  else
    raise exception 'invalid retire mode' using errcode = '22023';
  end if;
  if v_status in ('unreferenced', 'failed', 'blocked') then
    perform private.enqueue_image_job(p_image_id, 'image_purge',
      case v_status when 'blocked' then p_reason when 'failed' then 'processing_failed' else 'unreferenced' end);
    -- D-43: nothing in the deletion path needs the uploader any more.
    update public.images set uploader_id = null where image_id = p_image_id and uploader_id is not null;
  end if;
end $$;
