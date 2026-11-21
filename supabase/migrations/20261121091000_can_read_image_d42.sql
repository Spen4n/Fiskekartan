-- Task 30.2 (D-42; Requirements 14.15, 16.10, 21.9, 21.2): an image is readable only while the
-- image's original pin (images.uploaded_to_pin_id) is readable by the caller. Owners of
-- Favorite_Copies lose access when the original is private or deleted and regain it when it is
-- public again. Nothing is copied or deleted; the decision is made at read time.
--
-- Rule: image active AND storage_path = name AND can_read_pin(uploaded_to_pin_id)
--       AND at least one active slot on a pin the caller can read.
-- The slot condition is kept from the earlier rule on purpose: without it, a Guest could read
-- an image that the original owner had removed from the public original but that a private
-- copy still references.
--
-- The Storage policy pin_images_read keeps calling private.can_read_image(name).
--
-- Slot rows: the copy owner must not even see the slot rows (image ids) of a private original's
-- images, so pin_images_read_active uses the same origin check. Decision: hide consistently.
-- Reserved slots (own uploads in progress) are unchanged. Image ids are not secret on their own
-- (a file needs the policy), but hiding them keeps the Web_Client from showing empty frames.
--
-- Known limitation (Requirement 21.7): a signed URL issued while access existed stays valid
-- until it expires (10 minutes), and files are cached with max-age=600.

-- Is the image active and its original pin readable by the caller? Never raises.
create function private.image_origin_readable(p_image_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.images i
     where i.image_id = p_image_id
       and i.status = 'active'
       and private.can_read_pin(i.uploaded_to_pin_id)
  )
$$;
revoke execute on function private.image_origin_readable(uuid) from public, anon, authenticated;
grant execute on function private.image_origin_readable(uuid) to anon, authenticated;

create or replace function private.can_read_image(p_name text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  v_image_id uuid;
begin
  if p_name is null or p_name !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$' then
    return false;
  end if;
  v_image_id := split_part(p_name, '/', 1)::uuid;
  return exists (
    select 1
      from public.images i
     where i.image_id = v_image_id
       and i.status = 'active'
       and i.storage_path = p_name
       and private.can_read_pin(i.uploaded_to_pin_id)
       and exists (select 1 from public.pin_images s
                    where s.image_id = i.image_id and s.slot_state = 'active'
                      and private.can_read_pin(s.pin_id))
  );
end $$;

alter policy pin_images_read_active on public.pin_images
  using (slot_state = 'active'
         and exists (select 1 from public.pins p where p.pin_id = pin_images.pin_id)
         and private.image_origin_readable(image_id));
