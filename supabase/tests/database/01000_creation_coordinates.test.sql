-- FL4 uses the existing create_pin and save_pin_edit RPCs. Synthetic accounts,
-- coordinates and restriction polygon are scoped to this rolled-back transaction.
begin;
select plan(14);

select tests.create_user(gen_random_uuid()::text || '@example.test') as owner,
       tests.create_user(gen_random_uuid()::text || '@example.test') as other_user \gset
insert into public.restricted_zones (name, area, source_url)
values ('FL4 synthetic restriction',
        'SRID=4326;MULTIPOLYGON(((-125 -35,-124 -35,-124 -34,-125 -34,-125 -35)))'::extensions.geography,
        'https://example.test/fl4-fixture');

-- The selected point is in the first cell. Match only the fixture ID so other pins
-- in the same viewport cannot change the expected result.
select -34.125::float8 as lat, -124.375::float8 as lng \gset
-- Use the independent log-tan form of spherical Mercator. map_point uses asinh(tan(phi)).
-- Both axes have longitude-degree units. Centre cell zero on the fixture, away from all edges.
with centre as (
  select :'lng'::float8 as x, degrees(ln(tan(pi()/4 + radians(:'lat'::float8)/2))) as y
), cells as (
  select i, x + (i%5 - 0.5)*0.01 as west, y + (i/5 - 0.5)*0.01 as south
  from centre cross join generate_series(0,19) i
)
select jsonb_agg(jsonb_build_array(jsonb_build_array(west,south), jsonb_build_array(west+0.01,south),
       jsonb_build_array(west+0.01,south+0.01), jsonb_build_array(west,south+0.01)) order by i) as grid
from cells \gset

select tests.authenticate_as(:'owner');
select public.create_pin('FL4 selected point', :'lat', :'lng', 'unknown', null, null, 'private') as pin \gset
select is((select latitude from public.pins where pin_id = :'pin'), :'lat'::float8, 'chosen latitude is stored');
select is((select longitude from public.pins where pin_id = :'pin'), :'lng'::float8, 'chosen longitude is stored');
select is((select visibility from public.pins where pin_id = :'pin'), 'private', 'the private choice is preserved');
select is((select spot->>'id' from public.get_map_zones(:'grid',2) where zone = 0),
          :'pin', 'the owner can find the selected point in its expected map cell');
select throws_ok(format('update public.pins set longitude = 12 where pin_id = %L', :'pin'),
                 '42501', null, 'even the owner cannot move the saved pin directly');
select throws_ok(format('select tests.edit_pin(%L,%L)', :'pin', '{"latitude":12,"longitude":13}'),
                 '22023', 'invalid_edit', 'the edit RPC rejects coordinates');
select throws_ok($$select public.create_pin('Outside range', 91, 0, 'no', null, null, 'private')$$,
                 '23514', null, 'the usual coordinate range check still applies');
select throws_ok($$select public.create_pin('Restricted', -34.125, -124.375, 'no', null, null, 'public')$$,
                 'FK003', 'restricted_area', 'the usual restriction applies at public creation');

select tests.authenticate_as(:'other_user');
select is_empty(format('select latitude, longitude from public.pins where pin_id = %L', :'pin'),
                'a second account cannot read the private coordinates');
select ok(not exists (select 1 from public.get_map_zones(:'grid',7) where spot->>'id' = :'pin'),
          'a second account does not receive the private map marker');
select ok(not ((public.get_map_zone_detail(:'grid',7,0)->'spots') @> jsonb_build_array(jsonb_build_object('id', :'pin'::text))),
          'a second account cannot find the private spot in area details');
select tests.as_anon();
select is_empty(format('select latitude, longitude from public.pins where pin_id = %L', :'pin'),
                'a guest cannot read the private coordinates');
select ok(not exists (select 1 from public.get_map_zones(:'grid',7) where spot->>'id' = :'pin'),
          'a guest does not receive the private map marker');
select ok(not ((public.get_map_zone_detail(:'grid',7,0)->'spots') @> jsonb_build_array(jsonb_build_object('id', :'pin'::text))),
          'a guest cannot find the private spot in area details');
select tests.clear_auth();
select * from finish();
rollback;
