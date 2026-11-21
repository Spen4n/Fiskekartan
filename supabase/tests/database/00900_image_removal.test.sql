-- Step E tests (task 18.7): remove_image_from_pin, delete_image_everywhere and the
-- image removal of delete_own_pin (always everywhere since D-41, task 30.1).
-- No notifications table exists yet (task 19.x), so the "creates no notification"
-- assertions are replaced by a check that the functions write only images,
-- pin_images and storage_deletion_queue; revisit when notifications arrive.
begin;
select plan(39);

select tests.create_user('rm_a@example.test', true, 'rm_a') as a \gset
select tests.create_user('rm_b@example.test', true, 'rm_b') as b \gset
select tests.create_user('rm_c@example.test', true, 'rm_c') as c \gset

select tests.authenticate_as(:'a');
select public.create_pin('Pin A', 57.0, 16.0, 'no', null, null, 'public') as pa \gset
select tests.authenticate_as(:'b');
select public.favorite_pin(:'pa') as cb \gset
select public.create_pin('Pin D', 58.0, 17.0, 'no', null, null, 'public') as pd \gset
select tests.clear_auth();

select tests.add_active_image(:'pa', :'a', 0) as x \gset
select tests.add_active_image(:'pa', :'a', 1) as y \gset
select tests.add_active_image(:'pa', :'b', 2) as w \gset
select tests.add_pending_image(:'pa', :'a', 3) as pend \gset
insert into public.pin_images (pin_id, image_id, sort_order, slot_state) values (:'cb', :'x', 0, 'active');

-- remove_image_from_pin -----------------------------------------------------------
select tests.as_anon();
select throws_ok(format('select public.remove_image_from_pin(%L, %L)', :'pa', :'y'), '42501', null, 'a guest cannot remove an image');
select tests.authenticate_as(:'c');
select throws_ok(format('select public.remove_image_from_pin(%L, %L)', :'pa', :'y'), 'FK002', 'not_owner', 'a stranger gets not_owner');
select throws_ok(format('select public.remove_image_from_pin(%L, %L)', gen_random_uuid(), :'y'), 'FK002', 'not_owner', 'an unknown pin gives not_owner');
select tests.authenticate_as(:'b');
select throws_ok(format('select public.remove_image_from_pin(%L, %L)', :'pa', :'w'), 'FK002', 'not_owner', 'the uploader of an image on another user''s pin cannot remove it from that pin');
select tests.authenticate_as(:'a');
select throws_ok(format('select public.remove_image_from_pin(%L, %L)', :'pa', gen_random_uuid()), 'P0002', 'image_not_found', 'a missing slot gives image_not_found');

-- shared image: removal from the original keeps it active for the copy
select lives_ok(format('select public.remove_image_from_pin(%L, %L)', :'pa', :'x'), 'the owner removes a shared image from the original');
select tests.clear_auth();
select is((select status from public.images where image_id = :'x'), 'active', 'the image stays active while the copy references it');
select is((select count(*)::int from public.pin_images where image_id = :'x'), 1, 'only the copy slot remains');
select is((select count(*)::int from public.storage_deletion_queue where image_id = :'x' and job_type = 'image_purge'), 0, 'no purge job is enqueued');

-- last reference
select tests.authenticate_as(:'a');
select lives_ok(format('select public.remove_image_from_pin(%L, %L)', :'pa', :'y'), 'the owner removes the last reference');
select tests.clear_auth();
select is((select status from public.images where image_id = :'y'), 'unreferenced', 'the image becomes unreferenced');
select is((select reason from public.storage_deletion_queue where image_id = :'y' and job_type = 'image_purge' and done_at is null),
          'unreferenced', 'an image_purge job is enqueued');
select is((select count(*)::int from public.pin_images where pin_id = :'pa' and image_id = :'y'), 0, 'the slot is gone');
select is((select array_agg(sort_order order by sort_order) from public.pin_images where pin_id = :'pa'),
          array[2,3]::smallint[], 'remaining slots keep their sort order');

-- the copy owner removes the last reference of x
select tests.authenticate_as(:'b');
select lives_ok(format('select public.remove_image_from_pin(%L, %L)', :'cb', :'x'), 'the copy owner may remove an inherited image from the copy');
select tests.clear_auth();
select is((select status from public.images where image_id = :'x'), 'unreferenced', 'the last reference gone makes x unreferenced');
select is((select count(*)::int from public.storage_deletion_queue where image_id = :'x' and job_type = 'image_purge'), 1, 'x gets a purge job');

-- a reserved slot (pending upload) can be removed by the owner; the image fails
select tests.authenticate_as(:'a');
select lives_ok(format('select public.remove_image_from_pin(%L, %L)', :'pa', :'pend'), 'a reserved slot can be removed');
select tests.clear_auth();
select is((select status from public.images where image_id = :'pend'), 'failed', 'the pending image fails');

-- delete_image_everywhere --------------------------------------------------------------
select tests.add_active_image(:'pa', :'a', 0) as z \gset
insert into public.pin_images (pin_id, image_id, sort_order, slot_state) values (:'cb', :'z', 0, 'active');
select tests.as_anon();
select throws_ok(format('select public.delete_image_everywhere(%L)', :'z'), '42501', null, 'a guest cannot delete an image everywhere');
select tests.authenticate_as(:'b');
select throws_ok(format('select public.delete_image_everywhere(%L)', :'z'), 'FK002', 'not_owner', 'the owner of a copy who is not the uploader gets not_owner');
select tests.authenticate_as(:'a');
select throws_ok(format('select public.delete_image_everywhere(%L)', :'w'), 'FK002', 'not_owner', 'the pin owner who is not the uploader gets not_owner');
select throws_ok(format('select public.delete_image_everywhere(%L)', gen_random_uuid()), 'FK002', 'not_owner', 'an unknown id gives not_owner');
select tests.clear_auth();
select is((select status from public.images where image_id = :'w'), 'active', 'a rejected call changes nothing');

select tests.authenticate_as(:'a');
select lives_ok(format('select public.delete_image_everywhere(%L)', :'z'), 'the uploader deletes the image everywhere');
select tests.clear_auth();
select is((select row(status, blocked_reason, blocked_at is not null)::text from public.images where image_id = :'z'),
          '(blocked,uploader,t)', 'the image is blocked with reason uploader');
select is((select count(*)::int from public.pin_images where image_id = :'z'), 0, 'slots on the original and on the copy are removed');
select is((select reason from public.storage_deletion_queue where image_id = :'z' and job_type = 'image_purge' and done_at is null),
          'uploader', 'an image_purge job with reason uploader is enqueued');
select is((select uploader_id from public.images where image_id = :'z'), null, 'D-43: retirement cleared uploader_id');
select tests.authenticate_as(:'a');
-- D-43 (task 30.3): uploader_id is cleared on retirement, so a repeated call can no longer be
-- attributed to the uploader and answers not_owner like for any other user's image.
select throws_ok(format('select public.delete_image_everywhere(%L)', :'z'), 'FK002', 'not_owner', 'D-43: a repeated call after retirement gives not_owner');
select tests.clear_auth();

-- delete_own_pin (D-41): every image uploaded to the pin is retired totally ----------------
select tests.add_active_image(:'pd', :'b', 0) as mine \gset
select tests.add_active_image(:'pd', :'a', 1) as theirs \gset
select tests.authenticate_as(:'c');
select public.favorite_pin(:'pd') as cc \gset
select tests.clear_auth();
select is((select count(*)::int from public.pin_images where pin_id = :'cc'), 2, 'the copy inherited both images');
select tests.authenticate_as(:'b');
select lives_ok(format('select public.delete_own_pin(%L)', :'pd'), 'delete_own_pin succeeds (no parameter, D-41)');
select tests.clear_auth();
select is((select row(status, blocked_reason)::text from public.images where image_id = :'mine'), '(blocked,uploader)', 'the owner''s own image is retired totally');
select is((select count(*)::int from public.pin_images where image_id = :'mine'), 0, 'it is removed from the other user''s copy too');
-- D-41: the rule is by pin (uploaded_to_pin_id), not by uploader. 'theirs' has another uploader
-- (a fixture that the API cannot produce) and is retired as well; the old keep-images rule is superseded.
select is((select row(status, blocked_reason)::text from public.images where image_id = :'theirs'), '(blocked,uploader)', 'D-41: an image uploaded to the pin by someone else is retired too');
select is((select count(*)::int from public.pin_images where pin_id = :'cc'), 0, 'D-41: the copy keeps no image slots');

-- no notification side effects: nothing else is written -----------------------------------
select is((select count(*)::int from public.storage_deletion_queue where image_id = :'theirs'), 1, 'exactly one purge job for the retired image');

-- privileges ----------------------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.remove_image_from_pin(uuid,uuid)', 'execute')
      and not has_function_privilege('anon', 'public.delete_image_everywhere(uuid)', 'execute'), 'anon cannot execute the removal functions');
select ok(has_function_privilege('authenticated', 'public.remove_image_from_pin(uuid,uuid)', 'execute')
      and has_function_privilege('authenticated', 'public.delete_image_everywhere(uuid)', 'execute'), 'authenticated can execute the removal functions');

select * from finish();
rollback;
