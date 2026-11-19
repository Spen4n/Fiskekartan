-- Step E (accounts-and-pins, task 18.1): private Storage buckets, read helpers
-- and the read policy for pin-images (Requirement 21, Baseline 5.4).

-- Buckets. Both are private. Writes happen only through service_role (Edge
-- Functions) and signed upload URLs; clients get no write policies.
--  * pin-images: processed output only, always WebP. 2 MB is a ceiling well
--    above the expected ~300 kB per image (2048 px WebP) that still stops a
--    runaway processing result.
--  * uploads-raw: raw client uploads, 10 MB, JPEG, PNG, WebP, HEIC (Requirement 21.5).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('pin-images', 'pin-images', false, 2097152, array['image/webp']),
  ('uploads-raw', 'uploads-raw', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'image/heic'])
on conflict (id) do update
  set name = excluded.name,
      public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- May the caller read this pin? Public normal pins for everyone, own pins
-- (including own favourite copies, which are always private) for the owner.
-- auth.uid() is null for Guests, so a private pin never matches them.
create function private.can_read_pin(p_pin_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
      from public.pins p
      join public.pin_registry r on r.pin_id = p.pin_id
     where p.pin_id = p_pin_id
       and r.deleted_at is null
       and r.admin_removed_at is null
       and ((p.pin_type = 'normal' and p.visibility = 'public')
            or p.owner_id = (select auth.uid()))
  )
$$;

-- May the caller read the Storage object `name` in pin-images? Never raises:
-- anything but `{image_id}/{token}.webp` with valid UUIDs gives false.
create function private.can_read_image(p_name text)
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
      join public.pin_images s on s.image_id = i.image_id and s.slot_state = 'active'
     where i.image_id = v_image_id
       and i.status = 'active'
       and i.storage_path = p_name
       and private.can_read_pin(s.pin_id)
  );
end $$;

-- The policy runs as anon/authenticated. These roles have no USAGE on schema
-- private (kept that way on purpose, see security meta-test); EXECUTE alone is
-- enough because the policy references the function by OID.
revoke execute on function private.can_read_pin(uuid) from public, anon, authenticated;
revoke execute on function private.can_read_image(text) from public, anon, authenticated;
grant execute on function private.can_read_image(text) to anon, authenticated;

create policy pin_images_read on storage.objects for select to anon, authenticated
  using (bucket_id = 'pin-images' and private.can_read_image(name));
-- No insert/update/delete policies for anon/authenticated on any bucket and no
-- select policy on uploads-raw.
