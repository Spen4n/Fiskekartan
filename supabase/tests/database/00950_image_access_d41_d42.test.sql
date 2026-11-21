-- Tasks 30.1 to 30.4 and list_own_pins (D-41 to D-44): image removal with the pin, image access
-- through the original pin, uploader_id clearing, user ids in alert text, own pin listing.
begin;
select plan(66);

-- API roles have no USAGE on schema private; the wrapper makes the check callable. auth.uid()
-- still follows the JWT claims.
create function tests.can_read_image_950(p_name text) returns boolean
  language sql security definer set search_path = '' as $$ select private.can_read_image(p_name) $$;
grant execute on function tests.can_read_image_950(text) to anon, authenticated;

select tests.create_user('d42_o@example.test', true, 'd42_owner') as o \gset
select tests.create_user('d42_c@example.test', true, 'd42_copy') as c \gset
select tests.create_user('d42_c2@example.test', true, 'd42_copy2') as c2 \gset
select tests.create_user('d42_x@example.test', true, 'd42_other') as x \gset

select tests.authenticate_as(:'o');
select public.create_pin('Orig', 57.0, 16.0, 'no', null, null, 'public', array[]::int[], 'SECRET-NOTE') as p \gset
select public.create_pin('Own private', 57.1, 16.1, 'no', null, null, 'private') as p2 \gset
select tests.clear_auth();
select tests.add_active_image(:'p', :'o', 0) as img \gset
select storage_path as path from public.images where image_id = :'img' \gset
select tests.authenticate_as(:'c');
select public.favorite_pin(:'p') as cp \gset
select tests.authenticate_as(:'c2');
select public.favorite_pin(:'p') as cp2 \gset
select tests.clear_auth();

-- D-42: public original ---------------------------------------------------------------------
select tests.authenticate_as(:'o');
select is(tests.can_read_image_950(:'path'), true, 'the owner reads the image of a public original');
select tests.authenticate_as(:'c');
select is(tests.can_read_image_950(:'path'), true, 'a copy owner reads it while the original is public');
select tests.authenticate_as(:'x');
select is(tests.can_read_image_950(:'path'), true, 'another user reads it');
select tests.as_anon();
select is(tests.can_read_image_950(:'path'), true, 'a Guest reads it');

-- D-42: the original goes private ------------------------------------------------------------------
select tests.authenticate_as(:'o');
select lives_ok(format('select public.set_pin_visibility(%L, %L)', :'p', 'private'), 'the owner makes the original private');
select is(tests.can_read_image_950(:'path'), true, 'the owner still reads the image');
select is((select count(*)::int from public.pin_images where pin_id = :'p'), 1, 'the owner still sees the slot rows');
select tests.authenticate_as(:'c');
select is(tests.can_read_image_950(:'path'), false, 'the copy owner loses the image');
select is((select count(*)::int from public.pins where pin_id = :'cp'), 1, 'the copy owner still has the copy');
select is((select count(*)::int from public.pin_images where pin_id = :'cp'), 0, 'the slot rows of the private original''s image are hidden from the copy owner');
select tests.authenticate_as(:'x');
select is(tests.can_read_image_950(:'path'), false, 'another user cannot read it');
select tests.as_anon();
select is(tests.can_read_image_950(:'path'), false, 'a Guest cannot read it');

-- D-42: public again ------------------------------------------------------------------------------------
select tests.authenticate_as(:'o');
select lives_ok(format('select public.set_pin_visibility(%L, %L)', :'p', 'public'), 'the owner makes the original public again');
select tests.authenticate_as(:'c');
select is(tests.can_read_image_950(:'path'), true, 'the copy owner regains the image');
select is((select count(*)::int from public.pin_images where pin_id = :'cp'), 1, 'the slot rows are visible again');
select tests.as_anon();
select is(tests.can_read_image_950(:'path'), true, 'a Guest reads it again');

-- D-42: an image uploaded to the copy itself belongs to the copy ------------------------------------------
select tests.clear_auth();
select tests.add_active_image(:'cp', :'c', 1) as img_c \gset
select storage_path as path_c from public.images where image_id = :'img_c' \gset
select tests.authenticate_as(:'c');
select is(tests.can_read_image_950(:'path_c'), true, 'the copy owner reads own photo on the copy');
select tests.authenticate_as(:'o');
select is(tests.can_read_image_950(:'path_c'), false, 'the original owner cannot read it');
select tests.authenticate_as(:'x');
select is(tests.can_read_image_950(:'path_c'), false, 'another user cannot read it');
select tests.as_anon();
select is(tests.can_read_image_950(:'path_c'), false, 'a Guest cannot read it');

-- Private notes and image rows are not reachable through image access --------------------------------------
select tests.authenticate_as(:'c');
select throws_ok('select 1 from public.images', '42501', null, 'the images table has no API access');
select is_empty(format('select 1 from public.pin_private_notes where pin_id = %L', :'p'), 'a copy owner sees no private note of the original');
select tests.authenticate_as(:'x');
select is_empty(format('select 1 from public.pin_private_notes where pin_id = %L', :'p'), 'another user sees no private note of the original');

-- D-43: uploader_id -------------------------------------------------------------------------------------------
select tests.clear_auth();
select is((select uploader_id from public.images where image_id = :'img'), :'o'::uuid, 'a referenced image keeps its uploader');
select tests.add_active_image(:'p2', :'o', 0) as img_k \gset
select tests.add_active_image(:'p2', :'o', 1) as img_r \gset
select tests.add_pending_image(:'p2', :'o', 2) as img_pend \gset
select lives_ok(format('update public.images set uploader_id = null where image_id = %L', :'img_k'), 'images_forward_only allows clearing uploader_id');
select throws_ok(format('update public.images set uploader_id = %L where image_id = %L', :'c', :'img_k'), '42501', null, 'uploader_id cannot be changed to another user');
select tests.authenticate_as(:'o');
select lives_ok(format('select public.remove_image_from_pin(%L, %L)', :'p2', :'img_r'), 'the last reference is removed');
select tests.clear_auth();
select is((select row(status, uploader_id is null)::text from public.images where image_id = :'img_r'), '(unreferenced,t)', 'reference retirement clears uploader_id');
select is((select count(*)::int from public.storage_deletion_queue where image_id = :'img_r' and job_type = 'image_purge' and reason = 'unreferenced'), 1, 'and the purge job is queued');

-- D-41: copy owner deletes a copy that holds an own upload ----------------------------------------------------
select tests.add_active_image(:'cp2', :'c2', 1) as img_e \gset
select tests.authenticate_as(:'c2');
select lives_ok(format('select public.delete_own_pin(%L)', :'cp2'), 'a copy owner deletes the copy');
select tests.clear_auth();
select is((select row(status, blocked_reason, uploader_id is null)::text from public.images where image_id = :'img_e'), '(blocked,uploader,t)', 'the copy owner''s own upload is retired totally and the uploader cleared');
select is((select status from public.images where image_id = :'img'), 'active', 'the inherited image stays active');
select is((select array_agg(pin_id order by pin_id) from public.pin_images where image_id = :'img'), (select array_agg(x order by x) from unnest(array[:'p'::uuid, :'cp'::uuid]) x), 'the inherited image keeps the slots of the original and of the other copy');

-- list_own_pins -----------------------------------------------------------------------------------------------------
select tests.authenticate_as(:'o');
select is((select array_agg(name order by name) from public.list_own_pins()), array['Orig', 'Own private'], 'the owner lists the own public and private pin');
select is((select array_agg(visibility order by name) from public.list_own_pins()), array['public', 'private'], 'with their visibility');
select pin_id as first_id from public.list_own_pins(1) \gset
select is((select count(*)::int from public.list_own_pins(1)), 1, 'p_limit limits the page');
select is((select count(*)::int from public.list_own_pins(5, :'first_id')), 1, 'p_after continues after the last pin');
select tests.authenticate_as(:'c');
select is((select array_agg(pin_type) from public.list_own_pins()), array['favorite'], 'a copy owner lists only the own copy');
select is((select array_agg(pin_id) from public.list_own_pins()), array[:'cp'::uuid], 'and not the original');
select tests.authenticate_as(:'x');
select is((select count(*)::int from public.list_own_pins()), 0, 'a user without pins gets nothing and no public pin of others');
select tests.as_anon();
select throws_ok('select * from public.list_own_pins()', '42501', null, 'a Guest cannot call list_own_pins');
select is(pg_get_function_result('public.list_own_pins(integer,uuid,text,text)'::regprocedure),
          'TABLE(pin_id uuid, pin_type text, visibility text, name text, latitude double precision, longitude double precision, permit_required text, created_at timestamp with time zone, is_favorite boolean, original_pin_id uuid, favorite_count integer, published_at timestamp with time zone)',
          'list_own_pins returns only pin columns, no owner id, note or other user data');
select tests.authenticate_as(:'o');

-- D-41: deleting an own pin with pending and referenced images -----------------------------------------------------
select lives_ok(format('select public.delete_own_pin(%L)', :'p2'), 'the owner deletes the private pin');
select tests.clear_auth();
select is((select row(status, blocked_reason, uploader_id is null, raw_path is not null)::text from public.images where image_id = :'img_pend'), '(blocked,uploader,t,t)', 'a pending image is blocked, its uploader cleared, its raw path kept for the worker');
select is((select row(status, uploader_id is null)::text from public.images where image_id = :'img_k'), '(blocked,t)', 'the active image is blocked');
select is((select count(*)::int from public.storage_deletion_queue where image_id in (:'img_pend', :'img_k') and job_type = 'image_purge' and reason = 'uploader'), 2, 'both are queued for purge');

-- D-41: deleting the original with a copy that holds an own photo ---------------------------------------------------
select tests.authenticate_as(:'o');
select lives_ok(format('select public.delete_own_pin(%L)', :'p'), 'the owner deletes the original');
select is((select count(*)::int from public.list_own_pins()), 0, 'deleted pins are no longer listed');
select tests.clear_auth();
select is((select row(status, blocked_reason, uploader_id is null)::text from public.images where image_id = :'img'), '(blocked,uploader,t)', 'the original''s image is blocked everywhere');
select is((select count(*)::int from public.storage_deletion_queue where image_id = :'img' and job_type = 'image_purge' and reason = 'uploader'), 1, 'and queued for purge');
select tests.authenticate_as(:'c');
select is(tests.can_read_image_950(:'path'), false, 'the copy owner cannot read the deleted original''s image');
select is((select count(*)::int from public.pins where pin_id = :'cp'), 1, 'the copy survives with its text, position and species');
select is((select count(*)::int from public.pin_images where pin_id = :'cp' and image_id = :'img'), 0, 'without the original''s image');
select is(tests.can_read_image_950(:'path_c'), true, 'the copy owner''s own photo on the copy survives');
select tests.clear_auth();

-- D-44: no user ids in alert text ---------------------------------------------------------------------------------------
select is(private.sanitize_alert_detail('unknown image object bucket=uploads-raw name=' || :'o' || '/' || :'img'),
          'unknown image object bucket=uploads-raw name=<user>/' || :'img', 'a raw object name loses the uploader id and keeps the image id');
select is(private.sanitize_alert_detail('raw ' || upper(:'o') || '/' || :'img' || ' failed'),
          'raw <user>/' || :'img' || ' failed', 'an upper-case uploader id in a raw path is redacted');
select is(private.sanitize_alert_detail('bucket=uploads-raw name=' || :'o' || '/not-an-image'),
          'bucket=uploads-raw name=<user>/not-an-image', 'a raw object with an unexpected second part is redacted too');
select is(private.sanitize_alert_detail('bucket=pin-images name=' || :'img' || '/' || :'img_c' || '.webp'),
          'bucket=pin-images name=' || :'img' || '/' || :'img_c' || '.webp', 'processed names {image_id}/{token}.webp are unchanged');
select is(private.sanitize_alert_detail('failed for uploader_id=' || :'o' || ' and user: ' || :'c'),
          'failed for uploader_id=<user> and user: <user>', 'labelled user ids are redacted');
select is(private.sanitize_alert_detail('image ' || :'img' || ' not found'), 'image ' || :'img' || ' not found', 'image ids stay');

-- Alerts produced by the reconciler over raw objects of several users
insert into storage.objects (bucket_id, name, created_at, updated_at) values
  ('uploads-raw', :'o' || '/' || gen_random_uuid()::text, now() - interval '25 hours', now() - interval '25 hours'),
  ('uploads-raw', :'c' || '/' || gen_random_uuid()::text, now() - interval '25 hours', now() - interval '25 hours'),
  ('uploads-raw', :'x' || '/garbage', now() - interval '25 hours', now() - interval '25 hours');
select private.reconcile_storage() as rec \gset
select ok((:'rec'::jsonb ->> 'unknown_alerts')::int >= 3, 'the reconciler raised alerts for the unknown raw objects');
select is((select count(*)::int from public.storage_alerts a
            where exists (select 1 from unnest(array[:'o', :'c', :'c2', :'x']) u where a.detail ilike '%' || u || '%')), 0,
          'no alert detail contains any of the users'' ids');
select is((select count(*)::int from public.storage_alerts where alert_type = 'unknown_image_object' and detail like 'unknown image object bucket=uploads-raw name=<user>/%'), 3,
          'the alerts name bucket and a redacted object name');
select is((select count(*)::int from public.storage_alerts where detail ~* '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}($|[^.0-9a-f])'), 0,
          'no alert detail contains a raw path {uploader_id}/{image_id}');

-- list_own_pins privileges ---------------------------------------------------------------------------------------------------------
select ok(has_function_privilege('authenticated', 'public.list_own_pins(integer,uuid,text,text)', 'execute')
      and not has_function_privilege('anon', 'public.list_own_pins(integer,uuid,text,text)', 'execute'), 'list_own_pins is for authenticated only');
select ok(has_function_privilege('authenticated', 'public.delete_own_pin(uuid)', 'execute')
      and not has_function_privilege('anon', 'public.delete_own_pin(uuid)', 'execute')
      and to_regprocedure('public.delete_own_pin(uuid,boolean)') is null, 'delete_own_pin has one parameter and is for authenticated only');

select * from finish();
rollback;
