-- Step E tests (task 18.1): buckets, read helpers and Storage policies.
begin;
select plan(27);

-- Bucket configuration (Requirements 21.1, 21.5)
select is((select public from storage.buckets where id = 'pin-images'), false, 'pin-images is private');
select is((select public from storage.buckets where id = 'uploads-raw'), false, 'uploads-raw is private');
select is((select file_size_limit from storage.buckets where id = 'uploads-raw'), 10485760::bigint, 'uploads-raw is limited to 10 MB');
select is((select array_agg(m order by m) from storage.buckets b, unnest(b.allowed_mime_types) m where b.id = 'uploads-raw'),
          array['image/heic', 'image/jpeg', 'image/png', 'image/webp'], 'uploads-raw accepts JPEG, PNG, WebP and HEIC');
select is((select allowed_mime_types from storage.buckets where id = 'pin-images'), array['image/webp'], 'pin-images accepts WebP only');
select ok((select file_size_limit from storage.buckets where id = 'pin-images') is not null, 'pin-images has a size limit');
select is((select count(*)::int from storage.buckets where public), 0, 'no bucket is public');

-- API roles have no USAGE on schema private, so direct calls go through a
-- transaction-local wrapper. auth.uid() still follows the JWT claims.
create function tests.can_read_image(p_name text) returns boolean
  language sql security definer set search_path = '' as $$ select private.can_read_image(p_name) $$;
grant execute on function tests.can_read_image(text) to anon, authenticated;

-- Fixtures
select tests.create_user('owner@example.test', true, 'owner_one') as ow \gset
select tests.create_user('other@example.test', true, 'other_one') as ot \gset
select tests.authenticate_as(:'ow');
select public.create_pin('Public', 57.0, 16.0, 'no', null, null, 'public') as pubpin \gset
select public.create_pin('Private', 57.1, 16.1, 'no', null, null, 'private') as privpin \gset
select tests.clear_auth();
select tests.add_active_image(:'pubpin', :'ow', 0) as img_pub \gset
select tests.add_active_image(:'privpin', :'ow', 0) as img_priv \gset
select tests.add_pending_image(:'pubpin', :'ow', 1) as img_pending \gset
select tests.add_active_image(:'pubpin', :'ow', 2) as img_blocked \gset
select tests.add_active_image(:'pubpin', :'ow', 3) as img_unref \gset
-- An active image without any slot
insert into public.images (image_id, uploader_id, uploaded_to_pin_id, storage_path, status, upload_window_ends_at)
  values ('00000000-0000-0000-0000-0000000000a1', :'ow', :'pubpin', '00000000-0000-0000-0000-0000000000a1/00000000-0000-0000-0000-0000000000b1.webp', 'active', now());
select private.retire_image(:'img_blocked', 'total', 'admin');
update public.images set status = 'unreferenced' where image_id = :'img_unref';

select path as p_pub from (select storage_path as path from public.images where image_id = :'img_pub') s \gset
select path as p_priv from (select storage_path as path from public.images where image_id = :'img_priv') s \gset
select path as p_pending from (select coalesce(storage_path, :'img_pending' || '/' || gen_random_uuid() || '.webp') as path from public.images where image_id = :'img_pending') s \gset
select path as p_unref from (select storage_path as path from public.images where image_id = :'img_unref') s \gset
select path as p_blocked from (select storage_path as path from public.images where image_id = :'img_blocked') s \gset

-- Helper correctness
select tests.authenticate_as(:'ow');
select is(tests.can_read_image(:'p_pub'), true, 'the owner reads an image of an own public pin');
select is(tests.can_read_image(:'p_priv'), true, 'the owner reads an image of an own private pin');
select tests.authenticate_as(:'ot');
select is(tests.can_read_image(:'p_pub'), true, 'another user reads an image of a public pin');
select is(tests.can_read_image(:'p_priv'), false, 'another user cannot read an image of a private pin');
select tests.as_anon();
select is(tests.can_read_image(:'p_pub'), true, 'a Guest reads an image of a public pin');
select is(tests.can_read_image(:'p_priv'), false, 'a Guest cannot read an image of a private pin');
select is(tests.can_read_image(:'p_pending'), false, 'a reserved (pending) image is not readable');
select is(tests.can_read_image(:'p_unref'), false, 'an unreferenced image is not readable');
select tests.authenticate_as(:'ow');
select is(tests.can_read_image(:'p_blocked'), false, 'a blocked image is not readable, even by its uploader');
select is(tests.can_read_image(:'img_pub' || '/' || gen_random_uuid() || '.webp'), false, 'a path that differs from storage_path is not readable');
select is(tests.can_read_image('00000000-0000-0000-0000-0000000000a1/00000000-0000-0000-0000-0000000000b1.webp'), false, 'an active image without a slot is not readable');
select is(array[tests.can_read_image(null), tests.can_read_image(''), tests.can_read_image('not-a-uuid/x.webp'),
                tests.can_read_image(:'img_pub' || '.webp'), tests.can_read_image('../' || :'p_pub')],
          array[false, false, false, false, false], 'malformed names give false without raising');
select tests.clear_auth();

-- Storage policy end to end
insert into storage.objects (bucket_id, name, owner) values ('pin-images', :'p_pub', null), ('pin-images', :'p_priv', null);
insert into storage.objects (bucket_id, name, owner) values ('uploads-raw', :'ow' || '/' || :'img_pending', null);
select tests.as_anon();
select is((select count(*)::int from storage.objects where bucket_id = 'pin-images'), 1, 'a Guest sees only the public pin image object');
select is((select count(*)::int from storage.objects where bucket_id = 'uploads-raw'), 0, 'a Guest sees no uploads-raw object');
select tests.authenticate_as(:'ow');
select is((select count(*)::int from storage.objects where bucket_id = 'pin-images'), 2, 'the owner sees both own images');
select is((select count(*)::int from storage.objects where bucket_id = 'uploads-raw'), 0, 'not even the uploader reads uploads-raw');
select tests.clear_auth();

-- No client write policies and no read policy on uploads-raw
select is_empty($$ select policyname::text from pg_policies where schemaname = 'storage' and tablename = 'objects'
  and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL') and (roles && array['anon', 'authenticated']::name[] or roles = array['public']::name[]) $$,
  'no write policy for anon or authenticated on storage.objects');
select is_empty($$ select policyname::text from pg_policies where schemaname = 'storage' and tablename = 'objects'
  and cmd in ('SELECT', 'ALL') and qual ~ 'uploads-raw' $$, 'no read policy mentions uploads-raw');
select is((select count(*)::int from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'pin_images_read'
           and cmd = 'SELECT' and roles @> array['anon', 'authenticated']::name[]), 1, 'pin_images_read is a select policy for anon and authenticated');
select ok(not has_schema_privilege('anon', 'private', 'usage') and not has_function_privilege('anon', 'private.can_read_pin(uuid)', 'execute')
          and not has_function_privilege('authenticated', 'private.can_read_pin(uuid)', 'execute'),
          'can_read_pin is not callable by API roles');

select * from finish();
rollback;
