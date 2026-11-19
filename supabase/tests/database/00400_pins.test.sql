-- Step C tests (tasks 6.5, 6.6, 6.8, 6.9, 7.3): protected writes, restricted
-- areas, private notes, profile pin RPCs, species search and limits.
begin;
select plan(61);

select tests.create_user('owner@example.test', true, 'pin_owner') as o \gset
select tests.create_user('other@example.test', true, 'other_user') as x \gset
select tests.create_user('new@example.test', false, 'unverified') as unv \gset

-- Species fixtures (draft species hidden).
insert into public.species (slug, scientific_name, name_sv, name_en, status) values
  ('abborre', 'Perca fluviatilis', 'Abborre', 'European perch', 'approved'),
  ('gadda', 'Esox lucius', 'Gädda', 'Northern pike', 'approved'),
  ('roding', 'Salvelinus alpinus', 'Röding', 'Arctic char', 'approved'),
  ('testart', 'Testus draftus', 'Testart', 'Draft fish', 'draft');
insert into public.species_aliases (species_id, lang, alias)
  select species_id, 'sv', name_sv from public.species union all
  select species_id, 'en', name_en from public.species;
select species_id as perch from public.species where slug = 'abborre' \gset
select species_id as pike from public.species where slug = 'gadda' \gset
select species_id as char from public.species where slug = 'roding' \gset
select species_id as draft from public.species where slug = 'testart' \gset

-- create_pin as owner
select tests.authenticate_as(:'o');
select public.create_pin('  Augerumsån  ', 56.2, 15.6, 'unknown', null, 'River mouth', 'public', array[:perch, :pike], 'secret spot') as pub \gset
select public.create_pin('Hemlig vik', 58.0, 16.0, 'yes') as priv \gset
select is((select name from public.pins where pin_id = :'pub'), 'Augerumsån', 'name is trimmed');
select is((select visibility from public.pins where pin_id = :'priv'), 'private', 'default_pin_visibility (private) applies when none is given');
select is((select array_agg(species_id order by sort_order) from public.pin_species where pin_id = :'pub'), array[:perch, :pike], 'species are stored in order');
select is((select note from public.pin_private_notes where pin_id = :'pub'), 'secret spot', 'owner reads the own note');
select is((select count(*)::int from public.pins), 2, 'owner sees both own pins');
select throws_ok($$select public.create_pin('', 1, 1, 'yes')$$, '23514', null, 'empty name is rejected');
select throws_ok($$select public.create_pin(repeat('x', 81), 1, 1, 'yes')$$, '23514', null, 'an 81-character name is rejected');
select throws_ok($$select public.create_pin('x', 91, 1, 'yes')$$, '23514', null, 'latitude above 90 is rejected');
select throws_ok($$select public.create_pin('x', 1, 181, 'yes')$$, '23514', null, 'longitude above 180 is rejected');
select throws_ok($$select public.create_pin('x', 1, 1, 'maybe')$$, '23514', null, 'unknown permit status is rejected');
select throws_ok($$select public.create_pin('x', 1, 1, 'yes', repeat('p', 501))$$, '23514', null, 'permit info above 500 characters is rejected');
select throws_ok($$select public.create_pin('x', 1, 1, 'yes', null, repeat('d', 2001))$$, '23514', null, 'description above 2000 characters is rejected');
select throws_ok(format('select public.create_pin(%L, 1, 1, %L, null, null, null, array[%s])', 'x', 'yes', :draft), '22023', 'unknown_species', 'draft species cannot be attached');
select throws_ok(format('select public.set_pin_species(%L, (select array_agg(g) from generate_series(1, 16) g))', :'priv'), '22023', 'too_many_species', 'more than 15 species is rejected');
select lives_ok(format('select public.set_pin_species(%L, array[%s])', :'priv', :char), 'owner sets species on a pin');
select lives_ok($$select public.create_pin('Tom anteckning', 1, 1, 'no', null, null, 'private', '{}', '')$$, 'an empty note is allowed');

-- Protected writes (Property 18 examples)
select throws_ok(format('update public.pins set owner_id = %L where pin_id = %L', :'x', :'pub'), '42501', null, 'owner_id cannot be updated');
select throws_ok(format('update public.pins set visibility = %L where pin_id = %L', 'private', :'pub'), '42501', null, 'visibility cannot be updated directly');
select throws_ok(format('update public.pins set is_favorite = true where pin_id = %L', :'pub'), '42501', null, 'is_favorite cannot be updated directly');
select throws_ok(format('update public.pins set pin_type = %L where pin_id = %L', 'favorite', :'pub'), '42501', null, 'pin_type cannot be updated');
select throws_ok(format('update public.pins set pin_design_snapshot = %L where pin_id = %L', '{}', :'pub'), '42501', null, 'pin_design_snapshot cannot be updated');
select throws_ok($$insert into public.pins (pin_id, owner_id, pin_type, name, latitude, longitude, permit_required) values (gen_random_uuid(), auth.uid(), 'normal', 'x', 1, 1, 'yes')$$, '42501', null, 'direct insert into pins is rejected');
select throws_ok($$insert into public.pin_registry (pin_id, pin_kind, owner_id) values (gen_random_uuid(), 'normal', auth.uid())$$, '42501', null, 'direct insert into pin_registry is rejected');
select throws_ok($$select * from public.pin_registry$$, '42501', null, 'pin_registry is not readable');
select throws_ok($$select * from public.pin_activity_log$$, '42501', null, 'pin_activity_log is not readable');
select throws_ok($$select owner_id from public.pins$$, '42501', null, 'owner_id is not selectable');
select throws_ok($$delete from public.pins$$, '42501', null, 'pins cannot be deleted directly');
select lives_ok(format('update public.pins set name = %L, description = %L where pin_id = %L', 'Augerumsån nedre', 'Edited', :'pub'), 'owner edits content columns');
select tests.clear_auth();
select is((select count(*)::int from public.pin_activity_log where user_id = :'o'), 3, 'only the three successful creations consumed quota, not edits or failed calls');

-- Other user and anon
select tests.authenticate_as(:'x');
select is((select array_agg(pin_id) from public.pins), array[:'pub'::uuid], 'another user sees only the public pin');
select is_empty($$select * from public.pin_private_notes$$, 'another user sees no notes, also on public pins');
select is((select count(*)::int from public.pin_species), 2, 'species of visible pins only');
select lives_ok(format('update public.pins set name = %L where pin_id = %L', 'hacked', :'pub'), 'update of a foreign pin runs');
select tests.clear_auth();
select is((select name from public.pins where pin_id = :'pub'), 'Augerumsån nedre', 'but changes nothing on a foreign pin');
select tests.authenticate_as(:'x');
select throws_ok(format('select public.set_pin_visibility(%L, %L)', :'pub', 'private'), 'FK002', 'not_owner', 'set_pin_visibility rejects a foreign pin');
select throws_ok(format('select public.delete_own_pin(%L)', :'pub'), 'FK002', 'not_owner', 'delete_own_pin rejects a foreign pin');
select throws_ok(format('insert into public.pin_private_notes values (%L, %L)', :'pub', 'mine'), '42501', null, 'a note cannot be added to a foreign pin');
select tests.as_anon();
select is((select count(*)::int from public.pins), 1, 'anon sees only public normal pins');
select throws_ok($$select * from public.pin_private_notes$$, '42501', null, 'anon cannot read notes');
select throws_ok($$select public.create_pin('x', 1, 1, 'yes')$$, '42501', null, 'anon cannot create pins');
select tests.authenticate_as(:'unv');
select throws_ok($$select public.create_pin('x', 1, 1, 'yes')$$, '28000', 'not_authenticated', 'an unverified account cannot create pins');
select tests.clear_auth();

-- Profile pin RPCs (Property 35, pin part)
select tests.as_anon();
select is((select favorite_total from public.get_profile_favorite_total('PIN_OWNER')), 0, 'favourite total of a visitable profile');
select is((select array_agg(pin_id) from public.list_profile_pins('pin_owner')), array[:'pub'::uuid], 'profile lists public normal pins only');
select is_empty($$select * from public.list_profile_pins('unverified')$$, 'an unverified account lists nothing');
select is_empty($$select * from public.get_profile_favorite_total('nobody_here')$$, 'unknown profile has no total');
select is((select count(*)::int from public.get_pin_owner_info(array[:'pub'::uuid, :'priv'::uuid])), 1, 'owner info only for readable pins');
select is((select owner_username from public.get_pin_owner_info(array[:'pub'::uuid])), 'pin_owner', 'owner info returns the username for a public pin');
select throws_ok($$select * from public.get_pin_owner_info((select array_agg(gen_random_uuid()) from generate_series(1, 51)))$$, '22023', 'too_many_ids', 'more than 50 ids is rejected');
select tests.authenticate_as(:'o');
select is((select is_own from public.get_pin_owner_info(array[:'priv'::uuid])), true, 'the owner gets info for an own private pin');
select tests.clear_auth();

-- Species search (Property 10 examples)
select tests.as_anon();
select is((select array_agg(slug) from public.search_species('abb')), array['abborre'], '"abb" suggests Abborre');
select is((select array_agg(slug) from public.search_species('GÄD')), array['gadda'], 'search is case-insensitive');
select is((select array_agg(slug) from public.search_species('gadd')), array['gadda'], 'search is accent-insensitive');
select is((select array_agg(slug) from public.search_species('north')), array['gadda'], 'English names are aliases');
select is_empty($$select * from public.search_species('test')$$, 'draft species are not found');
select is_empty($$select * from public.search_species('%')$$, 'wildcards are literal');
select is_empty($$select * from public.search_species('')$$, 'an empty query returns nothing');
select is((select count(*)::int from public.species), 3, 'anon reads approved species only');
select throws_ok($$insert into public.species (slug, scientific_name, name_sv, name_en) values ('x', 'X x', 'X', 'X')$$, '42501', null, 'species cannot be written through the API');
select tests.clear_auth();

-- Deleting the pin deletes note and species, keeps the registry identity.
select tests.authenticate_as(:'o');
select lives_ok(format('select public.delete_own_pin(%L)', :'pub'), 'owner deletes a pin');
select tests.clear_auth();
select ok((select deleted_at is not null and owner_id = :'o'::uuid from public.pin_registry where pin_id = :'pub'), 'registry row stays with deleted_at');
select is((select count(*)::int from public.pin_private_notes where pin_id = :'pub') + (select count(*)::int from public.pin_species where pin_id = :'pub'), 0, 'note and species are deleted with the pin');

select * from finish();
rollback;