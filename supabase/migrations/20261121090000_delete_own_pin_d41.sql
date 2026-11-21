-- Task 30.1 (D-41; Requirements 9.14, 16.9, 19.14, 14.15): deleting a pin removes its images
-- everywhere. The opt-in parameter p_delete_images_everywhere and its keep-images behaviour
-- are gone, so the signature changes: the old two-argument function is dropped and a
-- one-argument function with the same name is created.
--
-- Which images are removed
--   * Every pending or active image with images.uploaded_to_pin_id = the deleted pin is
--     retired through Total_Removal (reason 'uploader': the owner's own deletion). Total
--     removal deletes its slots on every pin, including other users' Favorite_Copies, and
--     enqueues image_purge, which deletes the files. This does not depend on
--     images.uploader_id. On a normal pin all such images were uploaded by its owner (only
--     the owner can reserve a slot), so "uploaded to this pin" and "owned by this pin" agree.
--   * A Favorite_Copy deleted by its owner: images uploaded to the copy (the copy owner's own
--     photos, request_upload accepts the copy) belong to that pin only and are retired totally
--     as well. Slots on the copy that were inherited from the original (uploaded_to_pin_id is
--     the original) are only dereferenced: 'reference' retirement, the image survives while
--     the original or another copy still holds a slot.
--   * An inherited slot on a normal pin cannot exist (copies are always favourites). If an
--     image with another uploader were ever uploaded to this pin (not reachable through the
--     API), it is still retired totally, because it belongs to this pin; the rule is by pin,
--     not by uploader.
-- Favorite_Copies of the deleted original keep text, position and species and lose the images
-- (their slots disappear with the total removal). No notification is created.
--
-- Lock order is unchanged: pin FOR UPDATE, then image FOR UPDATE (inside retire_image) before
-- any pin_images row of that image is deleted; images are taken in image_id order.

drop function public.delete_own_pin(uuid, boolean);

create function public.delete_own_pin(p_pin_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_user();
  v_owner uuid;
  v_images uuid[];
  v_image uuid;
begin
  select p.owner_id into v_owner from public.pins p where p.pin_id = p_pin_id for update;
  if not found or v_owner <> v_uid then
    perform private.raise_error('not_owner');
  end if;
  for v_image in
    select i.image_id from public.images i
     where i.uploaded_to_pin_id = p_pin_id and i.status in ('pending', 'active')
     order by i.image_id
  loop
    perform private.retire_image(v_image, 'total', 'uploader');
  end loop;
  -- What is left are inherited slots of a Favorite_Copy: dereference after the pin is gone.
  select coalesce(array_agg(s.image_id order by s.image_id), '{}') into v_images
    from public.pin_images s where s.pin_id = p_pin_id;
  delete from public.pins where pin_id = p_pin_id;
  foreach v_image in array v_images loop
    perform private.retire_image(v_image, 'reference');
  end loop;
end $$;

revoke execute on function public.delete_own_pin(uuid) from public, anon, authenticated;
grant execute on function public.delete_own_pin(uuid) to authenticated;
