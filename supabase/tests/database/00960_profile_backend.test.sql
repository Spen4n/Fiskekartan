-- Profile backend (mission M1, D-49): published_at, id-keyed profile RPCs, own pin filters,
-- favourite counts and profile/own image listings.
begin;
select no_plan();

select tests.create_user('pa@example.test', true, 'prof_a') as a \gset
select tests.create_user('pb@example.test', true, 'prof_b') as b \gset
select tests.create_user('pc@example.test', true, 'prof_c') as c \gset

-- Fixtures: A owns three public pins, one private pin and one pin that will be toggled.
select tests.authenticate_as(:'a');
select public.create_pin('Pub A', 57.0, 16.0, 'yes', null, null, 'public') as pub_a \gset
select public.create_pin('Priv A', 57.1, 16.1, 'yes', null, null, 'private') as priv_a \gset
select public.create_pin('Pub B', 57.2, 16.2, 'yes', null, null, 'public') as pub_b \gset
select public.create_pin('Pub C', 57.3, 16.3, 'yes', null, null, 'public') as pub_c \gset
select public.create_pin('Toggle', 57.4, 16.4, 'yes', null, null, 'private') as tog \gset
select tests.clear_auth();
-- Distinct, known publication dates (all pins were created in one transaction).
update public.pins set published_at = now() - interval '3 days' where pin_id = :'pub_a';
update public.pins set published_at = now() - interval '2 days' where pin_id = :'pub_b';
update public.pins set published_at = now() - interval '1 day' where pin_id = :'pub_c';
select tests.add_active_image(:'pub_a', :'a', 0) as img_a0 \gset
select tests.add_active_image(:'pub_a', :'a', 1) as img_a1 \gset
select tests.add_active_image(:'priv_a', :'a', 0) as img_p0 \gset

-- published_at rules (D-49)
select is((select published_at from public.pins where pin_id = :'priv_a'), null, 'a pin created private has no publication date');
select ok((select published_at is not null from public.pins where pin_id = :'tog') is false, 'toggle pin starts without a date');
select tests.authenticate_as(:'a');
select public.set_pin_visibility(:'tog', 'public');
select tests.clear_auth();
select ok((select published_at is not null from public.pins where pin_id = :'tog'), 'private to public sets the date');
update public.pins set published_at = '2020-01-01 00:00:00+00' where pin_id = :'tog';
select tests.authenticate_as(:'a');
select public.set_pin_visibility(:'tog', 'private');
select tests.clear_auth();
select is((select published_at from public.pins where pin_id = :'tog'), '2020-01-01 00:00:00+00'::timestamptz, 'making a pin private keeps the date');
select tests.authenticate_as(:'a');
select public.set_pin_visibility(:'tog', 'public');
select throws_ok(format('update public.pins set published_at = now() where pin_id = %L', :'tog'), '42501', null, 'direct update of published_at is rejected');
select tests.clear_auth();
select is((select published_at from public.pins where pin_id = :'tog'), '2020-01-01 00:00:00+00'::timestamptz, 're-publishing does not change the date');
select ok((select published_at is not null from public.pins where pin_id = :'pub_a'), 'a pin created public has a date');
select is_empty($$select 1 from public.pins where pin_type = 'normal' and visibility = 'public' and published_at is null$$, 'every public normal pin has a date (backfill and trigger)');

-- Favourites: B favourites Pub A and Pub B, C favourites Pub A. A self-favourites Pub C.
select tests.authenticate_as(:'b');
select public.favorite_pin(:'pub_a') as copy_a \gset
select public.favorite_pin(:'pub_b') as copy_b \gset
select tests.authenticate_as(:'c');
select public.favorite_pin(:'pub_a') as copy_c \gset
select tests.authenticate_as(:'a');
select public.toggle_own_favorite(:'pub_c');
select tests.clear_auth();
select is_empty(format('select 1 from public.pins where pin_id in (%L, %L) and published_at is not null', :'copy_a', :'copy_b'), 'favourite copies never get a date');

-- Stable id from the exact username
select tests.as_anon();
select is((select user_id from public.get_public_profile('PROF_A')), :'a'::uuid, 'get_public_profile returns the stable user id');

-- list_profile_pins: popularity and publication order, keyset, privacy
select is((select array_agg(pin_id order by popularity desc, published_at, pin_id) from public.list_profile_pins(:'a', 'popular', 3)),
          array[:'pub_a'::uuid, :'pub_b'::uuid, :'tog'::uuid], 'top three by favourites, ties by oldest publication');
select is((select array_agg(pin_id) from public.list_profile_pins(:'a', 'published')),
          array[:'tog'::uuid, :'pub_a'::uuid, :'pub_b'::uuid, :'pub_c'::uuid], 'published order: public normal pins only, oldest first');
select is((select array_agg(pin_id) from public.list_profile_pins(:'a', 'published', 2)), array[:'tog'::uuid, :'pub_a'::uuid], 'first page');
select is((select array_agg(pin_id) from public.list_profile_pins(:'a', 'published', 2,
            (select published_at from public.list_profile_pins(:'a', 'published', 2) order by published_at desc limit 1), :'pub_a')),
          array[:'pub_b'::uuid, :'pub_c'::uuid], 'keyset page after (published_at, pin_id)');
select throws_ok(format('select * from public.list_profile_pins(%L, %L)', :'a', 'bogus'), '22023', 'invalid_sort', 'unknown sort is rejected');
select is_empty(format('select * from public.list_profile_pins(%L)', :'b'), 'favourite copies are never listed on a profile');
select is_empty($$select * from public.list_profile_pins(gen_random_uuid())$$, 'an unknown id lists nothing');

-- Favourites received and per-pin counts
select is((select favorite_total from public.get_profile_favorite_total(:'a')), 3, 'favourites received: copies of public pins, self-favourites excluded');
select is((select favorite_total from public.get_profile_favorite_total(:'b')), 0, 'copies do not count as received favourites');
select is((select count(*)::int from public.get_pin_owner_info(array[:'pub_a'::uuid, :'priv_a'::uuid])), 1, 'owner info only for readable pins');
select is((select favorite_count from public.get_pin_owner_info(array[:'pub_a'::uuid])), 2, 'public pin favourite count');
select is((select owner_id from public.get_pin_owner_info(array[:'pub_a'::uuid])), :'a'::uuid, 'owner info returns the stable owner id');
select tests.authenticate_as(:'b');
select is_empty(format('select 1 from public.get_pin_owner_info(array[%L::uuid])', :'priv_a'), 'a private pin of another user gives no count');
select is((select favorite_count from public.get_pin_owner_info(array[:'copy_a'::uuid])), null, 'a copy has no favourite count');
select is((select owner_id from public.get_pin_owner_info(array[:'copy_a'::uuid])), :'b'::uuid, 'own copy returns the own id');

-- list_own_pins
select tests.authenticate_as(:'a');
select is((select count(*)::int from public.list_own_pins()), 5, 'default lists all own pins');
select is((select array_agg(pin_id) from public.list_own_pins(200, null, 'private')), array[:'priv_a'::uuid], 'private filter');
select is((select count(*)::int from public.list_own_pins(200, null, 'public')), 4, 'public filter');
select is((select is_favorite from public.list_own_pins() where pin_id = :'pub_c'), true, 'self-favourite is exposed');
select is((select favorite_count from public.list_own_pins() where pin_id = :'pub_a'), 2, 'own favourite count');
select ok((select published_at is not null from public.list_own_pins() where pin_id = :'pub_a'), 'own published_at');
select is((select published_at from public.list_own_pins() where pin_id = :'priv_a'), null, 'own private pin has no date');
select tests.authenticate_as(:'b');
select is((select count(*)::int from public.list_own_pins(200, null, 'all', 'favorite')), 2, 'own favourite copies');
select is((select count(*)::int from public.list_own_pins(200, null, 'all', 'favorite') where original_pin_id = :'pub_a'), 1, 'copy exposes original_pin_id');
select ok((select bool_and(favorite_count is null and published_at is null and visibility = 'private') from public.list_own_pins(200, null, 'all', 'favorite')), 'copies: no count, no date, private');
select is_empty($$select * from public.list_own_pins(200, null, 'all', 'normal')$$, 'normal filter excludes copies');
select throws_ok($$select * from public.list_own_pins(200, null, 'secret')$$, '22023', 'invalid_filter', 'invalid filter is rejected');
select tests.as_anon();
select throws_ok($$select * from public.list_own_pins()$$, '42501', null, 'anon cannot list own pins');

-- Images
select is((select count(*)::int from public.list_profile_images(:'a')), 2, 'profile images: public pins only, not the private pin');
select ok((select bool_and(pin_id = :'pub_a'::uuid and storage_path is not null and pin_name = 'Pub A') from public.list_profile_images(:'a')), 'rows carry pin and storage path');
select is_empty(format('select * from public.list_profile_images(%L)', :'b'), 'copies never appear in the profile gallery');
select is_empty($$select * from public.list_profile_images(gen_random_uuid())$$, 'unknown id gives nothing');
select pin_id as fp, sort_order as fs from public.list_profile_images(:'a', null, null, 1) \gset
select is((select sort_order::int from public.list_profile_images(:'a', :'fp', :'fs', 1)), 1, 'keyset page returns the next image');
select is((select count(*)::int from public.list_profile_images(:'a', :'fp', 1, 1)), 0, 'no rows after the last image');
select throws_ok($$select * from public.list_own_images()$$, '42501', null, 'anon cannot list own images');
select tests.authenticate_as(:'a');
select is((select count(*)::int from public.list_own_images()), 3, 'owner sees images of public and private pins');
select tests.authenticate_as(:'b');
select is((select array_agg(pin_type) from public.list_own_images()), array['favorite', 'favorite'], 'copy images are listed while the original is public');
select is((select count(*)::int from public.list_own_images()) , 2, 'copy owner count');
select tests.authenticate_as(:'a');
select public.set_pin_visibility(:'pub_a', 'private');
select tests.as_anon();
select is((select count(*)::int from public.list_profile_images(:'a')), 0, 'private pin: no profile images');
select tests.authenticate_as(:'b');
select is((select count(*)::int from public.list_own_images()), 0, 'D-42: copy images hidden while the original is private');
select tests.authenticate_as(:'a');
select is((select count(*)::int from public.list_own_images()), 3, 'owner still sees own images');
select public.set_pin_visibility(:'pub_a', 'public');
select tests.as_anon();
select is((select count(*)::int from public.list_profile_images(:'a')), 2, 're-published pin shows its images again');
select tests.authenticate_as(:'a');
select public.delete_own_pin(:'pub_a');
select tests.as_anon();
select is((select count(*)::int from public.list_profile_images(:'a')), 0, 'D-41: deleted pin has no profile images');
select tests.authenticate_as(:'b');
select is((select count(*)::int from public.list_own_images()), 0, 'D-41: copy images gone after the original is deleted');
select tests.authenticate_as(:'a');
select is((select count(*)::int from public.list_own_images()), 1, 'owner keeps the private pin image');
select tests.clear_auth();

select * from finish();
rollback;
