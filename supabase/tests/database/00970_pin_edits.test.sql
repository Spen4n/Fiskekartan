-- Local pgTAP. No fixture survives the outer transaction.
begin;
select plan(47);

select tests.create_user('edit-owner@example.test') as owner \gset
select tests.create_user('edit-copy@example.test') as fan \gset
select tests.create_user('edit-other@example.test') as other \gset
select tests.authenticate_as(:'owner');
select public.create_pin('Original', 57.5, 15.5, 'no', null, 'Public text', 'public', '{}', 'Old note') as pin \gset
select updated_at as opening from public.pins where pin_id = :'pin' \gset
select tests.clear_auth();
select tests.add_active_image(:'pin', :'owner', 0) as first_image \gset
select count(*) from (select tests.add_active_image(:'pin', :'owner', n) from generate_series(1,6) n) made \gset
select tests.authenticate_as(:'fan');
select public.favorite_pin(:'pin') as copy \gset
select tests.authenticate_as(:'other');
select public.favorite_pin(:'pin') as second_copy \gset
select throws_ok(format('select * from public.list_pin_edit_photos(%L)', :'pin'), 'FK002', 'not_owner', 'a non-owner cannot inspect editor slots');
select throws_ok(format('select * from public.resume_pin_upload(%L,%L)', :'pin', :'first_image'), 'FK002', 'not_owner', 'a non-owner cannot obtain a ticket');
select throws_ok(format('select tests.edit_pin(%L,%L)', :'pin', '{"name":"Changed"}'), 'FK002', 'not_owner', 'a non-owner cannot edit a public pin');

select tests.authenticate_as(:'owner');
select throws_ok(format('update public.pins set latitude=58, longitude=16 where pin_id=%L', :'pin'), '42501', null, 'coordinates cannot be changed directly');
select throws_ok(format('select tests.edit_pin(%L,%L)', :'pin', '{"latitude":58}'), '22023', 'invalid_edit', 'edit RPC refuses position changes');
select throws_ok(format('update public.pins set description=%L where pin_id=%L', 'Partial', :'pin'), '42501', null, 'legacy direct edit cannot write public content');
select ok(not has_function_privilege('authenticated','public.set_pin_species(uuid,integer[])','execute'), 'legacy species writer is closed');
select throws_ok(format('select public.save_pin_edit(%L,gen_random_uuid(),%L,%L,%L,%L,%L,array[100])',
  :'pin', :'opening','private','{"name":"Draft","note":"New note"}','{}','{}'),
  'FK005','image_limit_reached','the eighth slot rejects the complete combined edit');
select is((select visibility || '/' || name from public.pins where pin_id=:'pin'),'public/Original','old public snapshot survives failure');
select is((select note from public.pin_private_notes where pin_id=:'pin'),'Old note','note rolled back with the edit');
select throws_ok(format('select public.save_pin_edit(%L,gen_random_uuid(),%L,%L,%L,array[%L]::uuid[])',
  :'pin',:'opening','private','{"description":"Secret","species":[-1]}',:'first_image'),
  '22023','unknown_species','a late failure rolls back visibility, text and reference removal');
select is((select updated_at from public.pins where pin_id=:'pin'), :'opening'::timestamptz,'failed save leaves the version unchanged');
select is((select count(*)::int from public.pin_images where pin_id=:'pin'),7,'all old photo references remain');
select throws_ok(format('select public.save_pin_edit(%L,gen_random_uuid(),%L,%L,%L,array[%L,gen_random_uuid()]::uuid[])',
  :'pin',:'opening','private','{}',:'first_image'), 'P0002','image_not_found','a failed second removal undoes the first');
select is((select count(*)::int from public.pin_images where pin_id=:'pin'),7,'a failed batch removes no slots');
select tests.as_anon();
select is((select description from public.pins where pin_id=:'pin'),'Public text','guest sees exactly the old text');
select ok(not has_function_privilege('anon','public.list_pin_edit_photos(uuid)','execute')
  and not has_function_privilege('anon','public.resume_pin_upload(uuid,uuid)','execute')
  and not has_function_privilege('anon','public.save_pin_edit(uuid,uuid,timestamptz,text,jsonb,uuid[],integer[],integer[])','execute'),
  'all edit endpoints require sign-in');

select tests.authenticate_as(:'owner');
select gen_random_uuid() as edit \gset
select (public.save_pin_edit(:'pin', :'edit', :'opening', 'private', '{"description":"Quiet bay","note":"New note"}',
  array[:'first_image']::uuid[], '{}', array[100]))[1] as reserved \gset
select is((select visibility || '/' || description from public.pins where pin_id=:'pin'),'private/Quiet bay','new content and privacy committed together');
select is((select note from public.pin_private_notes where pin_id=:'pin'),'New note','owner reads the private note');
select is(public.save_pin_edit(:'pin', :'edit', :'opening', 'private', '{"description":"Quiet bay","note":"New note"}',
  array[:'first_image']::uuid[], '{}', array[100]),array[:'reserved']::uuid[],'a replay returns the same reserved image');
select is((select count(*)::int from public.pin_images where pin_id=:'pin'),7,'a replay never double-reserves');
select throws_ok(format('select public.save_pin_edit(%L,gen_random_uuid(),%L,%L,%L)',:'pin',:'opening','public','{"name":"Stale"}'),
  'P0001','edit_conflict','a stale tab cannot republish the new content');
select throws_ok(format('select public.save_pin_edit(%L,%L,%L,%L,%L)',:'pin',:'edit',:'opening','private','{"name":"Changed intent"}'),
  'P0001','edit_conflict','an edit ID cannot confirm a different payload');
select is((select image_id from public.resume_pin_upload(:'pin',:'reserved')),:'reserved'::uuid,'owner signs the preassigned slot');
select is((select image_id from public.resume_pin_upload(:'pin',:'reserved')),:'reserved'::uuid,'signing retry uses same slot');
select throws_ok(format('select public.set_pin_visibility(%L,%L)',:'pin','public'),'P0001','uploads_pending','another tab cannot publish a pending private upload');
select tests.as_anon();
select is((select count(*)::int from public.pins where pin_id=:'pin'),0,'a new guest request cannot see the private edit');
select is((select count(*)::int from public.pin_images where pin_id=:'pin'),0,'guest cannot see the new image or slot');
select tests.authenticate_as(:'fan');
select is((select count(*)::int from public.pin_private_notes where pin_id=:'pin'),0,'another user cannot read the new private note');
select is((select description from public.pins where pin_id=:'copy'),'Public text','the copy kept the old description');
select is((select count(*)::int from public.pin_images where pin_id=:'copy'),0,'hidden inherited IDs stay hidden under RLS');
select is((select count(*)::int from public.list_pin_edit_photos(:'copy') where slot_state='unavailable' and image_id is null),7,
  'all seven hidden slots are counted without revealing IDs');
select updated_at as copy_version from public.pins where pin_id=:'copy' \gset
select throws_ok(format('select public.save_pin_edit(%L,gen_random_uuid(),%L,%L,%L,%L,%L,array[100])',
  :'copy',:'copy_version','private','{}','{}','{}'),'FK005','image_limit_reached','hidden slots count toward the server limit');
select (public.save_pin_edit(:'copy',gen_random_uuid(),:'copy_version','private','{}','{}',array[0],array[100]))[1] as copy_new \gset
select is((select count(*)::int from public.list_pin_edit_photos(:'copy') where slot_state='unavailable'),6,
  'an explicit release frees exactly one unavailable inherited slot');
select is((select count(*)::int from public.list_pin_edit_photos(:'copy') where image_id=:'copy_new' and slot_state='reserved'),1,
  'replacement reserved on the copy only');
select throws_ok(format('select * from public.resume_pin_upload(%L,%L)',:'copy',:'reserved'),'P0002','upload_unavailable',
  'owning a copy cannot authorize an original image ticket');
select throws_ok(format('select public.remove_image_from_pin(%L,%L)',:'pin',:'reserved'),'FK002','not_owner','a copy owner cannot remove an original slot');
select tests.clear_auth();
select is((select status from public.images where image_id=:'first_image'),'active','the shared image survives both reference removals');
select is((select count(*)::int from public.pin_images where pin_id=:'second_copy' and image_id=:'first_image'),1,'other snapshot keeps its reference');
select is((select count(*)::int from public.storage_deletion_queue where image_id=:'first_image' and job_type='image_purge'),0,'no global purge is queued for a referenced image');
select (public.claim_image_processing(:'reserved')->>'token') as token \gset
select is(public.activate_image(:'reserved',:'token',:'reserved'||'/'||:'token'||'.webp')->>'result','activated','existing upload pipeline activates the edited pin photo');
select tests.authenticate_as(:'owner');
select lives_ok(format('select public.set_pin_visibility(%L,%L)',:'pin','public'),'owner may publish after processing completes');
select tests.authenticate_as(:'fan');
select is((select count(*)::int from public.list_pin_edit_photos(:'copy') where slot_state='active'),6,'only the six retained original images return');
select is((select count(*)::int from public.pin_images where pin_id=:'copy' and image_id=:'reserved'),0,'new original photo never appears in the older snapshot');
select throws_ok(format('select public.save_pin_edit(%L,gen_random_uuid(),(select updated_at from public.pins where pin_id=%L),%L,%L,%L,array[1])',
  :'copy',:'copy','private','{}','{}'),'P0001','edit_conflict','a stale hidden-slot removal cannot discard a now-readable photo');
select is((select visibility from public.pins where pin_id=:'copy'),'private','copy remains private');

select tests.authenticate_as(:'other');
select is((select count(*)::int from public.list_pin_edit_photos(:'second_copy') where image_id=:'first_image' and slot_state='active'),
  1,'a retained snapshot again sees its saved image even after the original removed its own reference');

select * from finish();
rollback;
