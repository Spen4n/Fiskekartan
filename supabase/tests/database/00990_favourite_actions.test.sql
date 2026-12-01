-- FL3. Exercise the exposed RPCs as two authenticated users and an anonymous guest.
begin;
select plan(56);

select tests.create_user('fl3-a@example.test',true,'Fl3_A') as a,
       tests.create_user('fl3-b@example.test',true,'Fl3_B') as b \gset
select species_id as perch from public.species where slug='abborre' \gset
select species_id as pike from public.species where slug='gadda' \gset
select jsonb_agg(jsonb_build_array(jsonb_build_array(x,y),jsonb_build_array(x+1,y),
       jsonb_build_array(x+1,y+1),jsonb_build_array(x,y+1)) order by i) as grid
  from (select i,115+i%5 x,i/5 y from generate_series(0,19) i) areas \gset

select tests.authenticate_as(:'a');
select public.create_pin('Old bank',0.25,115.25,'yes','Old permit','Old description','public',array[:perch],'A note') as first_pin \gset
select public.create_pin('Old bank',0.25,115.25,'yes','Old permit','Old description','public',array[:perch],'A note') as second_pin \gset
select greatest(:'first_pin'::uuid,:'second_pin'::uuid) as orig, least(:'first_pin'::uuid,:'second_pin'::uuid) as rival \gset
select public.create_pin('Private bank',0.25,117.25,'no',null,null,'private') as priv \gset
select design_data as old_design from public.user_pin_designs \gset
select tests.clear_auth();
select tests.add_active_image(:'orig',:'a',0) as image_id \gset

select tests.as_anon();
select throws_ok(format('select public.favorite_pin(%L)',:'orig'),'42501',null,'guest cannot create a favourite');
select throws_ok('select * from public.list_my_favorites()','42501',null,'guest cannot list favourites');
select throws_ok(format('select public.get_my_favorite(%L)',:'orig'),'42501',null,'guest cannot inspect membership');
select throws_ok(format('select public.set_owned_favorite(%L,false)',:'orig'),'42501',null,'guest cannot change a favourite');
select throws_ok(format('select is_favorite from public.pins where pin_id=%L',:'orig'),'42501',null,'even public originals hide the self-favourite flag');
select is((select spot->>'id' from public.get_map_zones(:'grid',1)),:'rival','unmarked public tie uses the first id');

select tests.authenticate_as(:'b');
select is(public.get_my_favorite(:'orig'),null::uuid,'initially not saved');
select throws_ok(format('select public.favorite_pin(%L)',:'priv'),'P0002','pin_not_found','foreign private original rejected');
select public.favorite_pin(:'orig') as copy \gset
select is(public.get_my_favorite(:'orig'),:'copy'::uuid,'original resolves to caller copy id');
select is(public.get_my_favorite(:'copy'),:'copy'::uuid,'copy resolves to itself for its owner');
select is((select array_agg(pin_id) from public.list_my_favorites()),array[:'copy'::uuid],'only caller favourites in private list');
select is((select visibility from public.list_my_favorites()),'private','copy is private');
select is((select design_data from public.list_my_favorites()),:'old_design'::jsonb,'saved list exposes the stored design');
select throws_ok(format('select public.favorite_pin(%L)',:'orig'),'23505','already_favorited','repeated save cannot duplicate or inflate count');
select throws_ok(format('select public.set_owned_favorite(%L,false)',:'orig'),'FK002','not_owner','removal using a foreign original id rejected');
select throws_ok(format('update public.pin_registry set favorite_count=99 where pin_id=%L',:'orig'),'42501',null,'direct counter updates denied');
select is_empty(format('select note from public.pin_private_notes where pin_id=%L',:'copy'),'original private note was not copied');
select updated_at as copy_version from public.pins where pin_id=:'copy' \gset
select public.save_pin_edit(:'copy',gen_random_uuid(),:'copy_version','private','{"note":"B note"}');
select is((select note from public.pin_private_notes where pin_id=:'copy'),'B note','copy owner may add a private note');

select tests.authenticate_as(:'a');
select is_empty(format('select name from public.pins where pin_id=%L',:'copy'),'even original creator cannot open the private copy');
select is_empty(format('select note from public.pin_private_notes where pin_id=%L',:'copy'),'creator cannot read copy owner note');
select is(public.get_my_favorite(:'copy'),null::uuid,'membership does not reveal another user copy');
select throws_ok(format('select public.set_owned_favorite(%L,false)',:'copy'),'FK002','not_owner','cannot remove another user copy');
select public.set_owned_favorite(:'orig',true);
select public.set_owned_favorite(:'orig',true);
select is((select array_agg(pin_id) from public.list_my_favorites()),array[:'orig'::uuid],'repeated save on own normal pin sets one flag');
select is((select favorite_count from public.get_pin_owner_info(array[:'orig'::uuid])),1,'only B contributes to popularity');
select public.set_owned_favorite(:'orig',false);
select is((select count(*) from public.list_my_favorites()),0::bigint,'unmarking own normal does not delete the pin');
select tests.as_anon();
select is((select spot->>'id' from public.get_map_zones(:'grid',1)),:'orig','new favourite changes the cluster leader');
select is((select (spot->>'popularity')::int from public.get_map_zones(:'grid',1)),1,'map returns the committed count');
select is_empty(format('select name from public.pins where pin_id=%L',:'copy'),'guest never receives the private copy');

select tests.authenticate_as(:'a');
update public.user_pin_designs set design_data=jsonb_set(design_data,'{shapes,0,color}','7');
select updated_at as version from public.pins where pin_id=:'orig' \gset
select public.save_pin_edit(:'orig',gen_random_uuid(),:'version','private',
       jsonb_build_object('name','New bank','description','New private text','species',jsonb_build_array(:pike)));
select tests.authenticate_as(:'b');
select is_empty(format('select name from public.pins where pin_id=%L',:'orig'),'new reads cannot open private original');
select is((select name from public.list_my_favorites()),'Old bank','saved name survives a private edit');
select is((select description from public.pins where pin_id=:'copy'),'Old description','saved description survives');
select is((select array_agg(species_id) from public.pin_species where pin_id=:'copy'),array[:perch],'saved species survive');
select is((select design_data from public.list_my_favorites()),:'old_design'::jsonb,'saved design survives creator design edit');
select is_empty(format('select image_id from public.pin_images where pin_id=%L',:'copy'),'private original hides inherited images');
select public.set_owned_favorite(:'copy',false);
select is(public.get_my_favorite(:'orig'),null::uuid,'removal works while original private');
select tests.clear_auth();
select is((select favorite_count from public.pin_registry where pin_id=:'orig'),0,'removal decrements real count');
select is((select status from public.images where image_id=:'image_id'),'active','removing a copy keeps the original image');
select is((select image_id from public.pin_images where pin_id=:'orig'),:'image_id'::uuid,'original still holds its image slot');

select tests.authenticate_as(:'a');
select public.set_pin_visibility(:'orig','public');
select tests.as_anon();
select is((select spot->>'id' from public.get_map_zones(:'grid',1)),:'rival','removing a favourite restores the original tie after republication');
select tests.authenticate_as(:'b');
select public.favorite_pin(:'orig') as second_copy \gset
select tests.authenticate_as(:'a');
select public.delete_own_pin(:'orig');
select tests.authenticate_as(:'b');
select is((select name from public.list_my_favorites()),'New bank','copy taken later survives original deletion');
select is_empty(format('select image_id from public.pin_images where pin_id=%L',:'second_copy'),'deleted original loses inherited photos');
select public.set_owned_favorite(:'second_copy',false);
select is_empty('select pin_id from public.list_my_favorites()','last copy can be removed with its original gone');

select tests.clear_auth();
update public.pin_registry set admin_removed_at=now() where pin_id=:'rival';
select tests.authenticate_as(:'b');
select throws_ok(format('select public.favorite_pin(%L)',:'rival'),'P0002','pin_not_found','moderation mark blocks a direct save');
select tests.clear_auth();
update public.pin_registry set admin_removed_at=null where pin_id=:'rival';
update public.profiles set deletion_requested_at=now() where user_id=:'a';
select tests.authenticate_as(:'b');
select throws_ok(format('select public.favorite_pin(%L)',:'rival'),'P0002','pin_not_found','original of a deleting account is unavailable');
select tests.clear_auth();
update public.profiles set deletion_requested_at=null where user_id=:'a';
update auth.users set email_confirmed_at=null where id=:'a';
select tests.authenticate_as(:'b');
select throws_ok(format('select public.favorite_pin(%L)',:'rival'),'P0002','pin_not_found','an unconfirmed creator is unavailable');
select tests.clear_auth();
select is((select favorite_count from public.pin_registry where pin_id=:'rival'),0,'denied attempts have no effect');
-- Each public pin stays within 15 species. The union spans 24 distinct
-- species and excludes a 25th reported only by the viewer on a private pin.
select tests.authenticate_as(:'b');
select array_agg(species_id order by species_id) as approved_ids from
  (select species_id from public.species where status='approved' order by species_id limit 25) s \gset
select public.create_pin('Species bank west',0.25,118.25,'no',null,null,'public',(:'approved_ids'::int[])[1:15]);
select public.create_pin('Species bank east',0.25,118.25,'no',null,null,'public',(:'approved_ids'::int[])[11:24]);
select public.create_pin('Private reed bed',0.25,118.25,'no',null,null,'private',(:'approved_ids'::int[])[25:25]);
select is(jsonb_array_length(public.get_map_zone_detail(:'grid',7,3)->'species'),24,'member sees 24 public area species even with own private spot in the zone');
select tests.as_anon();
select is((select array_agg((v->>'id')::int order by (v->>'id')::int)
             from jsonb_array_elements(public.get_map_zone_detail(:'grid',7,3)->'species') v),
          (:'approved_ids'::int[])[1:24],'guest receives all unique public species and no private species');
-- Etapp E. A copy freezes species ids (above 27) and their order, adds no catalogue rows
-- and never leaks into area summaries; the original's later edits do not reach it.
select tests.create_user('fl3-c@example.test',true,'Fl3_C') as c \gset
select array_agg(species_id order by species_id) as high_ids from
  (select species_id from public.species where status='approved' order by species_id offset 27 limit 3) s \gset
select tests.authenticate_as(:'c');
select public.create_pin('Frozen bank',0.25,118.25,'no',null,null,'public',
       array[(:'high_ids'::int[])[3],(:'high_ids'::int[])[1],(:'high_ids'::int[])[2]]) as frozen \gset
select tests.authenticate_as(:'b');
select count(*) as species_rows from public.species \gset
select public.favorite_pin(:'frozen') as frozen_copy \gset
select is((select array_agg(species_id order by sort_order) from public.pin_species where pin_id=:'frozen_copy'),
          array[(:'high_ids'::int[])[3],(:'high_ids'::int[])[1],(:'high_ids'::int[])[2]],'copy keeps ids above 27 in the saved order');
select is((select count(*) from public.species),:'species_rows'::bigint,'favouriting adds no catalogue rows');
select tests.authenticate_as(:'c');
select updated_at as frozen_version from public.pins where pin_id=:'frozen' \gset
select public.save_pin_edit(:'frozen',gen_random_uuid(),:'frozen_version','public',
       jsonb_build_object('species',jsonb_build_array((:'approved_ids'::int[])[1])));
select is((select array_agg(species_id) from public.pin_species where pin_id=:'frozen'),array[(:'approved_ids'::int[])[1]],'original species were changed');
select tests.authenticate_as(:'b');
select is((select array_agg(species_id order by sort_order) from public.pin_species where pin_id=:'frozen_copy'),
          array[(:'high_ids'::int[])[3],(:'high_ids'::int[])[1],(:'high_ids'::int[])[2]],'copy list and order unchanged after the original edit');
select is((select count(*) from public.species),:'species_rows'::bigint,'editing the original adds no catalogue rows');
select is((select array_agg((v->>'id')::int order by (v->>'id')::int)
             from jsonb_array_elements(public.get_map_zone_detail(:'grid',7,3)->'species') v),
          (:'approved_ids'::int[])[1:24],'copy owner sees no copy or private-spot species in the area (own private pins are excluded too)');
select is((public.get_map_zone_detail(:'grid',7,3)->>'total')::int,5,'copy counts as a member of the cluster');
select tests.as_anon();
select is((select array_agg((v->>'id')::int order by (v->>'id')::int)
             from jsonb_array_elements(public.get_map_zone_detail(:'grid',7,3)->'species') v),
          (:'approved_ids'::int[])[1:24],'guest never receives copy species');
select * from finish();
rollback;
