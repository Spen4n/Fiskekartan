-- Step E (accounts-and-pins, task 18.7): image removal functions
-- (Baseline 6.5, design "remove_image_from_pin / delete_image_everywhere",
-- Requirements 9.10, 18.4, 18.5, 19.5 to 19.7, 30.17).
--
-- Review of delete_own_pin(p_pin_id, true) in 20261119011139_images_favorites.sql:
-- complete and correct, so it is NOT replaced. Only images with
-- images.uploader_id = caller on the deleted pin are retired totally (reason
-- 'uploader', slots removed on every pin including other users' favourite
-- copies); images uploaded by others are only dereferenced after the pin is
-- deleted. It creates no notification.
--
-- Lock order (consistent with activate_image, claim_image_processing and
-- retire_image, which all take the image row FOR UPDATE before touching
-- pin_images rows):
--   remove_image_from_pin:   pin FOR UPDATE -> image FOR UPDATE -> pin_images row
--   delete_image_everywhere: image FOR UPDATE -> pin_images rows
-- The image lock is always taken before any pin_images row is deleted, so no
-- cycle with activate_image (image -> pin_images row) is possible, and a
-- concurrent activation either finishes first (the slot is then removed) or
-- sees the retired image afterwards (status blocked/unreferenced: refused).
--
-- Slot numbers are not renumbered: request_upload fills the lowest free slot,
-- and renumbering would change the index of uploads still in flight.
-- No notification is created by either function (Requirement 30.17).

-- Error code for a missing slot: P0002 image_not_found, raised only after the
-- ownership check, so it reveals nothing to non-owners.

create function public.remove_image_from_pin(p_pin_id uuid, p_image_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_user();
  v_owner uuid;
begin
  select p.owner_id into v_owner from public.pins p where p.pin_id = p_pin_id for update;
  if not found or v_owner <> v_uid then
    perform private.raise_error('not_owner');
  end if;
  if not exists (select 1 from public.pin_images s where s.pin_id = p_pin_id and s.image_id = p_image_id) then
    raise exception 'image_not_found' using errcode = 'P0002';
  end if;
  -- Image lock before the slot row is deleted (lock order above).
  perform 1 from public.images i where i.image_id = p_image_id for update;
  delete from public.pin_images where pin_id = p_pin_id and image_id = p_image_id;
  perform private.retire_image(p_image_id, 'reference');
end $$;

create function public.delete_image_everywhere(p_image_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_user();
  v_uploader uuid;
begin
  select i.uploader_id into v_uploader from public.images i where i.image_id = p_image_id for update;
  -- Unknown ids and other people's images give the same answer (no enumeration).
  if not found or v_uploader is distinct from v_uid then
    perform private.raise_error('not_owner');
  end if;
  perform private.retire_image(p_image_id, 'total', 'uploader');
end $$;

revoke execute on function public.remove_image_from_pin(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.delete_image_everywhere(uuid) from public, anon, authenticated;
grant execute on function public.remove_image_from_pin(uuid, uuid) to authenticated;
grant execute on function public.delete_image_everywhere(uuid) to authenticated;
