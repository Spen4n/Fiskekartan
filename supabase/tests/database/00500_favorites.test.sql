-- Step D tests (tasks 11.1 to 11.5, 11.8): image rules, retirement, favourite
-- copies, self-favourites, deletion outcomes and permissions.
begin;
select plan(58);

select tests.create_user('creator@example.test', true, 'creator') as cr \gset
select tests.create_user('fan@example.test', true, 'fan_one') as fan \gset
select tests.create_user('fan2@example.test', true, 'fan_two') as fan2 \gset
select species_id as perch from public.species where slug = 'abborre' \gset

select tests.authenticate_as(:'cr');
select public.create_pin('Original', 57.0, 16.0, 'yes', 'Permit at shop', 'Good spot', 'public', array[:perch], 'creator note') as orig \gset
select public.create_pin('Privat', 57.1, 16.1, 'no', null, null, 'private') as privpin \gset
select tests.clear_auth();
select tests.add_active_image(:'orig', :'cr', 0) as img_a \gset
select tests.add_active_image(:'orig', :'cr', 1) as img_b \gset
select tests.add_pending_image(:'orig', :'cr', 2) as img_p \gset

-- Image lifecycle and slot rules
select throws_ok(format('update public.images set status = %L where image_id = %L', 'pending', :'img_a'), '23514', null, 'active -> pending is rejected');
select throws_ok(format('delete from public.images where image_id = %L', :'img_a'), '42501', null, 'image rows are never deleted');
select throws_ok(format('insert into public.pin_images values (%L, %L, 3, %L)', :'orig', :'img_p', 'active'), 'FK004', 'image_unavailable', 'a pending image cannot get an active slot');
select throws_ok(format('update public.pin_images set slot_state = %L where image_id = %L', 'active', :'img_p'), '23514', null, 'reserved -> active only through activate_image');
select throws_ok(format('insert into public.pin_images values (%L, %L, 6, %L)', :'privpin', :'img_p', 'reserved'), '23514', null, 'a reserved slot needs the image uploaded to that pin');

-- favorite_pin
select tests.authenticate_as(:'fan');
select public.favorite_pin(:'orig') as copy \gset
select is((select row(pin_type, visibility, name, latitude, longitude, permit_required, permit_info, description)::text from public.pins where pin_id = :'copy'),
          '(favorite,private,Original,57,16,yes,"Permit at shop","Good spot")', 'the copy carries the original fields and is private');
select is((select array_agg(species_id) from public.pin_species where pin_id = :'copy'), array[:perch], 'species are copied');
select is((select array_agg(image_id order by sort_order) from public.pin_images where pin_id = :'copy'), array[:'img_a'::uuid, :'img_b'::uuid], 'only active slots of active images are copied, in order');
select is_empty(format('select 1 from public.pin_private_notes where pin_id = %L', :'copy'), 'the creator note is not copied');
select is((select design_data from public.get_pin_owner_info(array[:'copy'::uuid])), (select design_data from public.get_pin_owner_info(array[:'orig'::uuid])), 'the copy holds the creator design snapshot');
select throws_ok(format('select public.favorite_pin(%L)', :'orig'), '23505', 'already_favorited', 'one copy per user per original');
select throws_ok(format('select public.favorite_pin(%L)', :'privpin'), 'P0002', 'pin_not_found', 'a private pin cannot be favourited');
select throws_ok(format('select public.favorite_pin(%L)', :'copy'), 'P0002', 'pin_not_found', 'a favourite copy cannot be favourited');
select throws_ok(format('select public.set_pin_visibility(%L, %L)', :'copy', 'public'), 'FK002', 'not_owner', 'a copy can never be published');
select throws_ok(format('select public.toggle_own_favorite(%L)', :'copy'), 'FK002', 'not_owner', 'a copy cannot be self-favourited');
select lives_ok(format('select tests.edit_pin(%L, jsonb_build_object(''name'', %L, ''description'', %L))', :'copy', 'My copy', 'Edited copy'), 'the copy owner edits the copy');
select lives_ok(format('insert into public.pin_private_notes values (%L, %L)', :'copy', 'fan note'), 'the copy owner adds an own note');
select tests.clear_auth();
select is((select name from public.pins where pin_id = :'orig'), 'Original', 'editing the copy leaves the original unchanged');
select is((select favorite_count from public.pin_registry where pin_id = :'orig'), 1, 'favorite_count counts the copy');
select is((select count(*)::int from public.pin_activity_log where user_id = :'fan' and event_type = 'create_favorite'), 1, 'favouriting consumes the copy quota');

-- Copies are readable only by their owner and never public
select tests.authenticate_as(:'fan2');
select is_empty(format('select 1 from public.pins where pin_id = %L', :'copy'), 'another user cannot read the copy');
select is_empty(format('select 1 from public.get_pin_owner_info(array[%L::uuid])', :'copy'), 'owner info omits other users'' copies');
select tests.as_anon();
select is_empty(format('select 1 from public.pins where pin_id = %L', :'copy'), 'anon cannot read the copy');
select is((select count(*)::int from public.pin_images where pin_id = :'orig'), 2, 'anon sees only active slots of the public original');
select tests.authenticate_as(:'cr');
select is((select count(*)::int from public.pin_images where pin_id = :'orig'), 3, 'the owner also sees the own reserved slot');
select throws_ok(format('select public.favorite_pin(%L)', :'orig'), 'FK006', 'own_pin_use_toggle', 'own pins cannot be copied');

-- Self-favourite
select is(public.toggle_own_favorite(:'privpin'), true, 'toggle marks an own pin');
select is(public.toggle_own_favorite(:'privpin'), false, 'toggling again unmarks it');
select is(public.toggle_own_favorite(:'orig'), true, 'a public own pin can be marked');
select tests.clear_auth();
select is((select favorite_count from public.pin_registry where pin_id = :'orig'), 1, 'self-favourites do not change favorite_count');
select is((select count(*)::int from public.pin_activity_log where user_id = :'cr'), 2, 'self-favourites consume no quota');
select tests.authenticate_as(:'fan');
select throws_ok(format('select public.toggle_own_favorite(%L)', :'orig'), 'FK002', 'not_owner', 'another user cannot toggle the pin');
select throws_ok(format('update public.pins set is_favorite = true where pin_id = %L', :'copy'), '42501', null, 'is_favorite cannot be set directly');
select throws_ok(format('update public.pin_images set slot_state = %L where pin_id = %L', 'reserved', :'copy'), '42501', null, 'slot state cannot be changed by the owner');
select lives_ok(format('update public.pin_images set sort_order = 5 where pin_id = %L and image_id = %L', :'copy', :'img_b'), 'the owner reorders slots');
select throws_ok(format('insert into public.pin_images values (%L, %L, 4, %L)', :'copy', :'img_a', 'active'), '42501', null, 'slots cannot be inserted directly');
select tests.clear_auth();

-- Deletion outcomes (Baseline 3.4)
select tests.authenticate_as(:'cr');
select lives_ok(format('select public.set_pin_visibility(%L, %L)', :'orig', 'private'), 'the original is made private');
select tests.clear_auth();
select is((select count(*)::int from public.pin_images where pin_id = :'copy'), 2, 'making the original private keeps the copy and its images');
select tests.authenticate_as(:'cr');
select lives_ok(format('select public.delete_own_pin(%L)', :'orig'), 'the creator deletes the original voluntarily');
select tests.clear_auth();
select is((select count(*)::int from public.pins where pin_id = :'copy'), 1, 'the copy survives voluntary deletion');
-- D-41 (task 30.1) supersedes the old rule that shared images stay active for copies: deleting the
-- original removes the images uploaded to it everywhere, including pending ones.
select is((select array_agg(status order by image_id) from public.images where image_id in (:'img_a', :'img_b', :'img_p')), array['blocked', 'blocked', 'blocked'], 'D-41: the original''s images, pending one included, are blocked');
select is((select count(*)::int from public.pin_images where pin_id = :'copy'), 0, 'D-41: the surviving copy keeps no image slots');
select is((select count(*)::int from public.storage_deletion_queue where image_id in (:'img_a', :'img_b', :'img_p') and job_type = 'image_purge' and reason = 'uploader'), 3, 'D-41: every image of the original is queued for purge');
select ok((select deleted_at is not null from public.pin_registry where pin_id = :'orig'), 'the original identity stays in pin_registry');

-- Reference removal of the last reference, then copy deletion
select tests.authenticate_as(:'fan');
select lives_ok(format('select public.delete_own_pin(%L)', :'copy'), 'the copy owner removes the copy');
select tests.clear_auth();
-- D-41: nothing is left to dereference; the unreferenced path is covered by remove_image_from_pin (00900).
select is((select array_agg(status) from public.images where image_id in (:'img_a', :'img_b')), array['blocked', 'blocked'], 'deleting the copy leaves the blocked images blocked');
select is((select count(*)::int from public.storage_deletion_queue where image_id in (:'img_a', :'img_b') and job_type = 'image_purge'), 2, 'each blocked image keeps exactly one purge job');
select is((select favorite_count from public.pin_registry where pin_id = :'orig'), 0, 'favorite_count drops when the copy is deleted');
select is((select count(*)::int from public.pin_registry where pin_id in (:'orig', :'copy')), 2, 'pin_registry rows are never deleted');

-- Re-creating a copy counts again; delete everywhere blocks own images
select tests.authenticate_as(:'cr');
select public.create_pin('Second', 57.2, 16.2, 'yes', null, null, 'public') as second \gset
select tests.clear_auth();
select tests.add_active_image(:'second', :'cr') as img_c \gset
select tests.authenticate_as(:'fan');
select public.favorite_pin(:'second') as copy2 \gset
select lives_ok(format('select public.delete_own_pin(%L)', :'copy2'), 'remove the copy');
select public.favorite_pin(:'second') as copy3 \gset
select tests.clear_auth();
select is((select count(*)::int from public.pin_activity_log where user_id = :'fan' and event_type = 'create_favorite'), 3, 're-creating a copy counts as a new event');
select tests.authenticate_as(:'cr');
select lives_ok(format('select public.delete_own_pin(%L)', :'second'), 'delete the pin and its photos everywhere (D-41: no extra parameter)');
select tests.clear_auth();
select is((select row(status, blocked_reason)::text from public.images where image_id = :'img_c'), '(blocked,uploader)', 'own photo is blocked with reason uploader');
select is_empty(format('select 1 from public.pin_images where image_id = %L', :'img_c'), 'no copy keeps the blocked photo');

-- Deleting only a copy dereferences: the image stays for the original (D-41 applies to originals)
select tests.authenticate_as(:'cr');
select public.create_pin('Third', 57.3, 16.3, 'no', null, null, 'public') as third \gset
select tests.clear_auth();
select tests.add_active_image(:'third', :'cr', 0) as img_d \gset
select tests.authenticate_as(:'fan2');
select public.favorite_pin(:'third') as copy4 \gset
select lives_ok(format('select public.delete_own_pin(%L)', :'copy4'), 'a copy owner deletes the copy');
select tests.clear_auth();
select is((select status from public.images where image_id = :'img_d'), 'active', 'deleting a copy leaves the original''s image active');
select is((select count(*)::int from public.pin_images where image_id = :'img_d'), 1, 'only the original slot remains');
select is((select count(*)::int from public.storage_deletion_queue where image_id = :'img_d'), 0, 'no purge job is created');

select * from finish();
rollback;