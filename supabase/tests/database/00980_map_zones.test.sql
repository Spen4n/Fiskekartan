-- Isolated role, spatial boundary, ranking and paging tests. All fixtures roll back.
begin;
select plan(50);

select tests.create_user('zones-a@example.test',true,'Zones_A') as a,
       tests.create_user('zones-b@example.test',true,'Zones_B') as b \gset
select species_id as perch from public.species where slug='abborre' \gset
select species_id as pike from public.species where slug='gadda' \gset

-- Same format as viewportCells. South-to-north ordering is also valid.
create function pg_temp.grid(x0 float8) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_array(jsonb_build_array(x,y),jsonb_build_array(x+1,y),
          jsonb_build_array(x+1,y+1),jsonb_build_array(x,y+1)) order by i)
  from (select i, x0+(i%5) x, i/5 y from generate_series(0,19) i) c
$$;
select pg_temp.grid(130) as grid, pg_temp.grid(179.5) as seam \gset

select tests.authenticate_as(:'a');
update public.user_pin_designs set design_data=jsonb_set(design_data,'{shapes,0,color}','2');
select design_data as original_design from public.user_pin_designs \gset
select public.create_pin('Reef',0.25,130.25,'no',null,null,'public',array[:perch],'A private test note') as original \gset
select public.create_pin('Low score',0.25,130.25,'yes',null,null,'public',array[:perch]) as quiet \gset
select public.create_pin('A reed bed',0.25,130.25,'unknown',null,null,'private',array[:pike]) as secret \gset
select public.toggle_own_favorite(:'original');
select tests.clear_auth();
select tests.add_active_image(:'original',:'a',0) as img \gset
select storage_path as photo_path from public.images where image_id=:'img' \gset
insert into storage.objects(bucket_id,name) values ('pin-images',:'photo_path');
select tests.authenticate_as(:'b');
select public.create_pin('B reed bed',0.25,132.2,'unknown',null,null,'private',array[:pike]) as b_private \gset
select public.favorite_pin(:'original') as copy \gset
select tests.authenticate_as(:'a');
update public.user_pin_designs set design_data=jsonb_set(design_data,'{shapes,0,color}','3');
select design_data as new_design from public.user_pin_designs \gset

select tests.as_anon();
select is((select sum(total)::int from public.get_map_zones(:'grid',7)),2,'guest sees only the two public normals, even with all flags');
select is((select count(*)::int from public.get_map_zones(:'grid',6)),0,'guest cannot request private categories');
select is((select spot->>'id' from public.get_map_zones(:'grid',7)),:'original','active favourite wins including coincident coordinates');
select is((select (spot->>'popularity')::int from public.get_map_zones(:'grid',7)),1,'unique copy counts once, self-favourite does not count');
select is((select spot->>'creator' from public.get_map_zones(:'grid',7)),'Zones_A','public username is returned');
select is((select spot->'design' from public.get_map_zones(:'grid',7)),:'new_design'::jsonb,'normal pin uses current creator design');
select is((select spot->'isOwn' from public.get_map_zones(:'grid',7)),'false'::jsonb,'guest is never the owner');
select is((select array_agg(k order by k) from public.get_map_zones(:'grid',7) z, lateral jsonb_object_keys(z.spot) k),
          array['creator','design','id','isOwn','latitude','longitude','name','permitRequired','pinType','popularity','visibility']::text[],
          'representative exposes only its allowlisted fields');
select is((select count(*)::int from storage.objects where bucket_id='pin-images' and name=:'photo_path'),1,
          'public gallery object is visible under its existing Storage policy');
select public.get_map_zone_detail(:'grid',7,0,null) as detail \gset
select is(jsonb_array_length(:'detail'::jsonb->'spots'),2,'low-score overlapping spot is discoverable');
select is((:'detail'::jsonb->'species'->0->>'id')::int,:perch,'area species comes from public spots');
select is(jsonb_array_length(:'detail'::jsonb->'species'),1,'overlapping public species are deduplicated; private species excluded');
select ok(position(:'img' in :'detail')=0 and position(:'photo_path' in :'detail')=0 and position(:'secret' in :'detail')=0 and position(:'copy' in :'detail')=0 and position('A private test note' in :'detail')=0
          and position(:'a' in :'detail')=0,'area metadata contains no private IDs, server owner ID or note');
select is(jsonb_array_length(public.get_map_zone_detail(:'grid',2,0,:'secret')->'spots'),0,'a cursor grants no private access');
select throws_ok('select * from public.pin_private_notes','42501',null,'guest cannot read the note table');
select throws_ok(format('select public.delete_own_pin(%L)',:'original'),'42501',null,'guest cannot delete even a public spot');

select tests.authenticate_as(:'a');
select is((select sum(total)::int from public.get_map_zones(:'grid',7)),3,'owner sees own private normal with both public normals');
select is((select spot->>'id' from public.get_map_zones(:'grid',2)),:'secret','own private filter surfaces the zero-score spot');
select is((select (spot->>'popularity')::int from public.get_map_zones(:'grid',2)),0,'private popularity is always zero');
select is((select spot->>'id' from public.get_map_zones(:'grid',4)),:'original','self favourite participates in the favourite category');
select is(jsonb_array_length(public.get_map_zone_detail(:'grid',2,0,null)->'species'),0,'owner-only area does not aggregate private species');
select tests.authenticate_as(:'b');
select is((select sum(total)::int from public.get_map_zones(:'grid',7)),4,'B sees public normals, own copy and own private normal');
select is((select spot->>'id' from public.get_map_zones(:'grid',2)),:'b_private','B never receives A private pin');
select is((select spot->'design' from public.get_map_zones(:'grid',4)),:'original_design'::jsonb,'copy uses its stored design snapshot');
select is((select (spot->>'popularity')::int from public.get_map_zones(:'grid',4)),0,'copy never inherits original popularity');
select throws_ok(format('select public.delete_own_pin(%L)',:'original'),'FK002','not_owner','authenticated nonowner cannot delete');
select throws_ok(format('select public.save_pin_edit(%L,gen_random_uuid(),now(),%L,%L)',:'original','public','{"name":"foreign"}'),
                 'FK002','not_owner','authenticated nonowner cannot edit');
select is((select count(*)::int from public.pin_private_notes where pin_id=:'original'),0,'nonowner cannot read even a public pin note');
select is((select count(*)::int from public.get_map_zones(:'grid',0)),0,'empty filter includes no categories');
select tests.authenticate_as(:'a');
select public.set_pin_visibility(:'original','private');
select tests.as_anon();
select is((select sum(total)::int from public.get_map_zones(:'grid',7)),1,'next guest request excludes privatized original');
select is((select count(*)::int from storage.objects where bucket_id='pin-images' and name=:'photo_path'),0,
          'new guest Storage reads lose access after privatization');
select ok(position(:'original' in public.get_map_zone_detail(:'grid',7,0,null)::text)=0,'fresh detail and species have the same privacy boundary');
select tests.authenticate_as(:'b');
select is((select sum(total)::int from public.get_map_zones(:'grid',7)),3,'B retains own snapshot when the original becomes private');
select is((select count(*)::int from public.pin_images where pin_id=:'copy'),0,'snapshot masks slots inherited from the private origin');
select is((select count(*)::int from storage.objects where bucket_id='pin-images' and name=:'photo_path'),0,
          'snapshot owner cannot read private origin image via Storage');
select is((select count(*)::int from public.pins where pin_id=:'original'),0,'direct detail read is also sealed after privatization');

-- Adjacent zones and antimeridian.
select tests.authenticate_as(:'a');
select public.create_pin('Boundary',0.5,131,'no',null,null,'public') as edge \gset
select public.create_pin('Date line east',0.25,179.8,'no',null,null,'public') as east \gset
select public.create_pin('Date line west',0.25,-179.8,'no',null,null,'public') as west \gset
select tests.as_anon();
select is((select sum(total)::int from public.get_map_zones(:'grid',1)),2,'shared edge counted exactly once');
select is((public.get_map_zone_detail(:'grid',1,0,null)->>'total')::int,2,'shared edge belongs to lower zone number');
select is((public.get_map_zone_detail(:'grid',1,1,null)->>'total')::int,0,'shared edge excluded from adjacent detail');
select is((select total::int from public.get_map_zones(:'seam',1) where zone=0),2,'one crossing polygon sees both sides of 180 degrees');
select is((select spot->>'id' from public.get_map_zones(:'seam',1) where zone=0),
          least(:'east'::uuid,:'west'::uuid)::text,'ties use ascending stable pin ID');
select throws_ok('select * from public.get_map_zones(''[]'',1)','22023','invalid_map_cells','malformed grid rejected');

-- 1,200 overlapping public pins, original with highest ID has one actual favourite.
-- Insert fixtures as DB owner to keep real creation quotas and application code intact.
select tests.clear_auth();
create temporary table density as select
  ('00000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid as id, i from generate_series(1,1200) i;
insert into public.pin_registry(pin_id,pin_kind,owner_id) select id,'normal',:'a' from density;
insert into public.pins(pin_id,owner_id,pin_type,visibility,name,latitude,longitude,permit_required)
 select id,:'a','normal','public','Density '||i,2.25,133.5,'no' from density;
select id as last_id from density where i=1200 \gset
select tests.authenticate_as(:'b');
select public.favorite_pin(:'last_id') as dense_copy \gset
select tests.as_anon();
select is((select total::int from public.get_map_zones(:'grid',1) where zone=13),1200,'summary counts beyond a 1000-row API ceiling');
select is((select spot->>'id' from public.get_map_zones(:'grid',1) where zone=13),:'last_id','last of 1200 wins on the complete candidate set');
select is(jsonb_array_length(public.get_map_zone_detail(:'grid',1,13,null)->'spots'),30,'detail limits only the returned page');
with recursive pages as (
 select public.get_map_zone_detail(:'grid',1,13,null) as page, 1 n
 union all select public.get_map_zone_detail(:'grid',1,13,(p.page->>'next')::uuid),n+1
   from pages p where p.page->>'next' is not null and n<42)
select is((select count(distinct spot->>'id')::int from pages, lateral jsonb_array_elements(page->'spots') spot),
          1200,'keyset paging enumerates every overlapping spot exactly once');
select tests.authenticate_as(:'b');
select public.delete_own_pin(:'dense_copy');
select tests.as_anon();
select is((select (spot->>'popularity')::int from public.get_map_zones(:'grid',1) where zone=13),0,'removing an active favourite changes rank on next read');
select tests.clear_auth();
update public.pin_registry set admin_removed_at=now() where pin_id=:'edge';
select tests.as_anon();
select is((public.get_map_zone_detail(:'grid',1,0,null)->>'total')::int,1,'administratively removed points do not contribute to aggregates');

select tests.clear_auth();
create temporary table spread as select gen_random_uuid() id, i from generate_series(0,19) i;
insert into public.pin_registry(pin_id,pin_kind,owner_id) select id,'normal',:'a' from spread;
insert into public.pins(pin_id,owner_id,pin_type,visibility,name,latitude,longitude,permit_required)
 select id,:'a','normal','public','Cell '||i,(i/5)+0.2,130+(i%5)+0.2,'no' from spread;
select tests.as_anon();
select is((select count(*)::int from public.get_map_zones(:'grid',7)),20,'20 occupied zones produce exactly 20 models despite high density');
select is((select sum(total)::int from public.get_map_zones(:'grid',7)),1221,'the model ceiling never truncates eligible places');

select * from finish();
rollback;
