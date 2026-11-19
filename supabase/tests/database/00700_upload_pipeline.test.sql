-- Step E tests (task 18.2): request_upload and the service-role image functions.
begin;
select plan(76);

-- The pgTAP session helpers are granted to anon/authenticated only.
grant usage on schema tests to service_role;
grant execute on all functions in schema tests to service_role;

select tests.create_user('up_a@example.test', true, 'up_a') as a \gset
select tests.create_user('up_b@example.test', true, 'up_b') as b \gset

select tests.authenticate_as(:'a');
select public.create_pin('Pin A', 57.0, 16.0, 'no', null, null, 'private') as pa \gset
select public.create_pin('Pin full', 57.1, 16.1, 'no', null, null, 'private') as pfull \gset
select public.create_pin('Pin gone', 57.2, 16.2, 'no', null, null, 'private') as pgone \gset
select public.create_pin('Pin public', 57.3, 16.3, 'no', null, null, 'public') as ppub \gset
select tests.authenticate_as(:'b');
select public.favorite_pin(:'ppub') as cb \gset
select tests.clear_auth();

-- request_upload ------------------------------------------------------------------
select tests.authenticate_as(:'a');
select image_id as i1, sort_order as s1, raw_path as r1 from public.request_upload(:'pa', 'image/jpeg', 1000) \gset
select is(:'s1'::int, 0, 'the first upload gets slot 0');
select is(:'r1', :'a' || '/' || :'i1', 'raw_path is {uid}/{image_id}');
select tests.clear_auth();
select is((select row(status, uploader_id, uploaded_to_pin_id, raw_path)::text from public.images where image_id = :'i1'),
          format('(pending,%s,%s,%s)', :'a', :'pa', :'r1'), 'a pending image is created for the uploader');
select ok((select upload_window_ends_at between now() + interval '2 hours 4 minutes' and now() + interval '2 hours 6 minutes'
             from public.images where image_id = :'i1'), 'the upload window is 2 h 5 min');
select is((select slot_state from public.pin_images where image_id = :'i1'), 'reserved', 'the slot is reserved');
select tests.authenticate_as(:'a');
select image_id as i2, sort_order as s2 from public.request_upload(:'pa', 'image/png', 2000) \gset
select is(:'s2'::int, 1, 'the second upload gets slot 1');
select tests.clear_auth();
delete from public.pin_images where image_id = :'i1';
select tests.authenticate_as(:'a');
select image_id as i3, sort_order as s3 from public.request_upload(:'pa', 'image/webp', 3000) \gset
select is(:'s3'::int, 0, 'the lowest free slot is reused');
select lives_ok(format('select * from public.request_upload(%L, %L, 10485760)', :'pa', 'image/heic'), 'heic and exactly 10 MB are accepted');

-- ownership, validation, guests
select tests.authenticate_as(:'b');
select throws_ok(format('select * from public.request_upload(%L, %L, 1000)', :'pa', 'image/jpeg'), 'FK002', 'not_owner', 'a non-owner is rejected');
select throws_ok(format('select * from public.request_upload(%L, %L, 1000)', gen_random_uuid(), 'image/jpeg'), 'FK002', 'not_owner', 'an unknown pin gives not_owner');
select lives_ok(format('select * from public.request_upload(%L, %L, 1000)', :'cb', 'image/jpeg'), 'the owner of a favourite copy may upload');
select tests.as_anon();
select throws_ok(format('select * from public.request_upload(%L, %L, 1000)', :'pa', 'image/jpeg'), '42501', null, 'a guest cannot call request_upload');
select tests.authenticate_as(:'a');
select throws_ok(format('select * from public.request_upload(%L, %L, 1000)', :'pgone', 'image/gif'), '22023', 'invalid_content_type', 'unsupported content type');
select throws_ok(format('select * from public.request_upload(%L, null, 1000)', :'pgone'), '22023', 'invalid_content_type', 'null content type');
select throws_ok(format('select * from public.request_upload(%L, %L, 0)', :'pgone', 'image/jpeg'), '22023', 'invalid_byte_size', 'size 0');
select throws_ok(format('select * from public.request_upload(%L, %L, -5)', :'pgone', 'image/jpeg'), '22023', 'invalid_byte_size', 'negative size');
select throws_ok(format('select * from public.request_upload(%L, %L, 10485761)', :'pgone', 'image/jpeg'), '22023', 'invalid_byte_size', 'size above 10 MB');
select throws_ok(format('select * from public.request_upload(%L, %L, null)', :'pgone', 'image/jpeg'), '22023', 'invalid_byte_size', 'null size');
select tests.clear_auth();
update public.pin_registry set admin_removed_at = now() where pin_id = :'pgone';
select tests.authenticate_as(:'a');
select throws_ok(format('select * from public.request_upload(%L, %L, 1000)', :'pgone', 'image/jpeg'), 'FK002', 'not_owner', 'an admin-removed pin is not uploadable');

-- limit of seven slots including reserved ones
select count(*) as n from (select public.request_upload(:'pfull', 'image/jpeg', 100) from generate_series(1, 7)) x \gset
select is((select count(*)::int from public.pin_images where pin_id = :'pfull'), 7, 'seven reservations are accepted');
select throws_ok(format('select * from public.request_upload(%L, %L, 100)', :'pfull', 'image/jpeg'), 'FK005', 'image_limit_reached', 'the eighth is rejected');
select tests.clear_auth();
select is((select array_agg(sort_order order by sort_order) from public.pin_images where pin_id = :'pfull'), array[0,1,2,3,4,5,6]::smallint[], 'slots 0 to 6 are all used');
-- a copy with inherited active images counts them
select tests.add_active_image(:'cb', :'a', 1);
select tests.add_active_image(:'cb', :'a', 2);
select tests.add_active_image(:'cb', :'a', 3);
select tests.add_active_image(:'cb', :'a', 4);
select tests.authenticate_as(:'b');
select lives_ok(format('select * from public.request_upload(%L, %L, 100)', :'cb', 'image/jpeg'), 'a copy with inherited images accepts uploads up to the limit');
select lives_ok(format('select * from public.request_upload(%L, %L, 100)', :'cb', 'image/jpeg'), 'a copy fills the last slot');
select throws_ok(format('select * from public.request_upload(%L, %L, 100)', :'cb', 'image/jpeg'), 'FK005', 'image_limit_reached', 'inherited and reserved slots count together');
select tests.clear_auth();

-- privileges --------------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.request_upload(uuid,text,bigint)', 'execute'), 'anon cannot execute request_upload');
select ok(has_function_privilege('authenticated', 'public.request_upload(uuid,text,bigint)', 'execute'), 'authenticated can execute request_upload');
select ok(not (has_function_privilege('anon', 'public.claim_image_processing(uuid)', 'execute')
            or has_function_privilege('authenticated', 'public.claim_image_processing(uuid)', 'execute')
            or has_function_privilege('anon', 'public.activate_image(uuid,uuid,text)', 'execute')
            or has_function_privilege('authenticated', 'public.activate_image(uuid,uuid,text)', 'execute')
            or has_function_privilege('anon', 'public.fail_image(uuid,uuid)', 'execute')
            or has_function_privilege('authenticated', 'public.fail_image(uuid,uuid)', 'execute')
            or has_function_privilege('anon', 'public.release_image_processing(uuid,uuid)', 'execute')
            or has_function_privilege('authenticated', 'public.release_image_processing(uuid,uuid)', 'execute')),
   'anon and authenticated cannot execute the service-role functions');
select ok(has_function_privilege('service_role', 'public.claim_image_processing(uuid)', 'execute')
      and has_function_privilege('service_role', 'public.activate_image(uuid,uuid,text)', 'execute')
      and has_function_privilege('service_role', 'public.fail_image(uuid,uuid)', 'execute')
      and has_function_privilege('service_role', 'public.release_image_processing(uuid,uuid)', 'execute'),
   'service_role can execute the service-role functions');
select tests.authenticate_as(:'a');
select throws_ok(format('select public.claim_image_processing(%L)', :'i2'), '42501', null, 'authenticated cannot claim');
select throws_ok(format('select public.activate_image(%L, %L, %L)', :'i2', gen_random_uuid(), 'x'), '42501', null, 'authenticated cannot activate');
select throws_ok(format('select public.fail_image(%L, %L)', :'i2', gen_random_uuid()), '42501', null, 'authenticated cannot fail an image');
select throws_ok(format('select public.release_image_processing(%L, %L)', :'i2', gen_random_uuid()), '42501', null, 'authenticated cannot release');
select tests.as_anon();
select throws_ok(format('select public.claim_image_processing(%L)', :'i2'), '42501', null, 'anon cannot claim');
select tests.clear_auth();

-- claim and lease --------------------------------------------------------------------
set local role service_role;
select public.claim_image_processing(:'i2') ->> 'result' as res \gset
select public.claim_image_processing(:'i2') ->> 'result' as res2 \gset
select is(:'res'::text, 'claimed', 'the first claim succeeds');
select is(:'res2'::text, 'processing_in_progress', 'a second claim sees the valid lease and gets no token');
select tests.clear_auth();
select ok((select processing_lease_until between now() + interval '2 minutes 50 seconds' and now() + interval '3 minutes 10 seconds'
             from public.images where image_id = :'i2'), 'the lease lasts 3 minutes');
select processing_token as t1 from public.images where image_id = :'i2' \gset
select isnt(:'t1'::text, null::text, 'a token is stored');
-- expiry
update public.images set processing_lease_until = now() - interval '1 second' where image_id = :'i2';
set local role service_role;
select public.claim_image_processing(:'i2') as c2 \gset
select is((:'c2'::jsonb) ->> 'result', 'claimed', 'an expired lease allows a new claim');
select (:'c2'::jsonb) ->> 'token' as t2 \gset
select isnt(:'t2'::text, :'t1'::text, 'the new claim has a new token');
select is((:'c2'::jsonb) ->> 'raw_path', (select raw_path from public.images where image_id = :'i2'), 'claim returns the raw path');
select is((:'c2'::jsonb) ->> 'uploader_id', :'a', 'claim returns the uploader');
-- release
select is(public.release_image_processing(:'i2', :'t1') ->> 'result', 'no_op', 'release with an old token is a no-op');
select is(public.release_image_processing(:'i2', gen_random_uuid()) ->> 'result', 'no_op', 'release with an unknown token is a no-op');
select is((select processing_token::text from public.images where image_id = :'i2'), :'t2', 'a no-op release leaves the token');
select is(public.release_image_processing(:'i2', :'t2') ->> 'result', 'released', 'release with the current token');
select ok((select processing_lease_until <= now() and status = 'pending' and processing_token::text = :'t2'
             from public.images where image_id = :'i2'), 'release ends the lease, keeps pending and keeps the token');
select is(public.activate_image(:'i2', :'t2', :'i2' || '/' || :'t2' || '.webp') ->> 'result', 'refused', 'the released processor can no longer activate');
select is((select count(*)::int from public.pin_images where image_id = :'i2' and slot_state = 'reserved'), 1, 'the reservation is kept after release');
select public.claim_image_processing(:'i2') as c3 \gset
select is((:'c3'::jsonb) ->> 'result', 'claimed', 'a retry claims immediately after release');
select (:'c3'::jsonb) ->> 'token' as t3 \gset
-- activate
select is(public.activate_image(:'i2', :'t2', :'i2' || '/' || :'t2' || '.webp') ->> 'result', 'refused', 'an old token is refused');
select is(public.activate_image(:'i2', :'t3', :'i2' || '/' || :'t2' || '.webp') ->> 'result', 'refused', 'a path with another token is refused');
select is(public.activate_image(:'i2', :'t3', 'x/' || :'t3' || '.webp') ->> 'result', 'refused', 'a path with another image id is refused');
select is((select status from public.images where image_id = :'i2'), 'pending', 'refusals leave the image pending');
select is(public.activate_image(:'i2', :'t3', :'i2' || '/' || :'t3' || '.webp') ->> 'result', 'activated', 'the valid token activates');
select is(public.activate_image(:'i2', :'t3', :'i2' || '/' || :'t3' || '.webp') ->> 'result', 'already_active', 'activation is idempotent');
select is(public.claim_image_processing(:'i2') ->> 'result', 'already_active', 'claiming an active image returns already_active');
select tests.clear_auth();
select is((select row(status, storage_path)::text from public.images where image_id = :'i2'),
          format('(active,%s/%s.webp)', :'i2', :'t3'), 'the image is active with its path');
select is((select slot_state from public.pin_images where image_id = :'i2'), 'active', 'the slot is active');
select is((select count(*)::int from public.storage_deletion_queue where image_id = :'i2' and job_type = 'raw_cleanup' and reason = 'sanitized' and done_at is null),
          1, 'raw_cleanup is enqueued');

-- expired lease at activation, slot gone, failed images ------------------------------
select tests.authenticate_as(:'a');
select image_id as i4 from public.request_upload(:'ppub', 'image/jpeg', 100) \gset
select image_id as i5 from public.request_upload(:'ppub', 'image/jpeg', 100) \gset
select image_id as i6 from public.request_upload(:'ppub', 'image/jpeg', 100) \gset
select tests.clear_auth();
set local role service_role;
select public.claim_image_processing(:'i4') ->> 'token' as t4 \gset
select public.claim_image_processing(:'i5') ->> 'token' as t5 \gset
select tests.clear_auth();
update public.images set processing_lease_until = now() - interval '1 second' where image_id = :'i4';
set local role service_role;
select is(public.activate_image(:'i4', :'t4', :'i4' || '/' || :'t4' || '.webp') ->> 'result', 'refused', 'an expired lease is refused at activation');
-- slot gone
select tests.clear_auth();
delete from public.pin_images where image_id = :'i5';
set local role service_role;
select is(public.activate_image(:'i5', :'t5', :'i5' || '/' || :'t5' || '.webp') ->> 'result', 'slot_gone', 'activation without a slot reports slot_gone');
select tests.clear_auth();
select is((select status from public.images where image_id = :'i5'), 'failed', 'the image is failed');
select is((select count(*)::int from public.storage_deletion_queue where image_id = :'i5' and job_type = 'image_purge' and done_at is null), 1, 'image_purge is enqueued');
-- claim with slot gone
delete from public.pin_images where image_id = :'i4';
update public.images set processing_lease_until = null where image_id = :'i4';
set local role service_role;
select is(public.claim_image_processing(:'i4') ->> 'result', 'failed', 'claiming without a slot fails the image');
select is(public.claim_image_processing(:'i5') ->> 'result', 'failed', 'claiming a failed image returns failed');
select is(public.claim_image_processing(gen_random_uuid()) ->> 'result', 'not_found', 'claiming an unknown image returns not_found');
select tests.clear_auth();
select is((select count(*)::int from public.storage_deletion_queue where image_id = :'i4' and job_type = 'image_purge' and done_at is null), 1, 'a slot-less claim enqueues image_purge');

-- fail_image ----------------------------------------------------------------------------
set local role service_role;
select public.claim_image_processing(:'i6') ->> 'token' as t6 \gset
select is(public.fail_image(:'i6', gen_random_uuid()) ->> 'result', 'refused', 'fail with a wrong token is refused');
select is((select status from public.images where image_id = :'i6'), 'pending', 'a refused fail leaves the image pending');
select is(public.fail_image(:'i6', :'t6') ->> 'result', 'failed', 'fail with the current token');
select is(public.fail_image(:'i6', :'t6') ->> 'result', 'already_failed', 'fail is idempotent');
select tests.clear_auth();
select ok((select status = 'failed' and processing_lease_until <= now() from public.images where image_id = :'i6'), 'the image is failed and the lease ended');
select is((select count(*)::int from public.pin_images where image_id = :'i6'), 0, 'the reservation is removed');
select is((select count(*)::int from public.storage_deletion_queue where image_id = :'i6' and job_type = 'image_purge' and reason = 'processing_failed' and done_at is null), 1, 'image_purge is enqueued');
set local role service_role;
select is(public.fail_image(:'i2', :'t3') ->> 'result', 'refused', 'an active image cannot be failed');
select tests.clear_auth();

select * from finish();
rollback;
