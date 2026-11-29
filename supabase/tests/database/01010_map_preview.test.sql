-- Local pgTAP. Isolate the viewport from pre-existing pins and roll back every fixture.
begin;
select plan(16);
select tests.create_user(gen_random_uuid()::text || '@example.test') as a,
       tests.create_user(gen_random_uuid()::text || '@example.test') as b,
       tests.create_user(gen_random_uuid()::text || '@example.test') as c \gset
select username as creator from public.profiles where user_id = :'a' \gset
select species_id as public_fish from public.species where slug = 'abborre' \gset
select species_id as private_fish from public.species where slug = 'gadda' \gset

with options as materialized (
  select -160 + random()*320 as lng, -60 + random()*120 as lat from generate_series(1,100)
), points as (
  select lng, lat, extensions.st_setsrid(extensions.st_makepoint(lng,lat),4326)::extensions.geography as location
    from options
)
select lng, lat from points o where not exists (
  select 1 from public.pins p where extensions.st_dwithin(p.location,o.location,2000)
) and not exists (
  select 1 from public.restricted_zones z where z.rule = 'no_publication'
    and (z.valid_from is null or z.valid_from <= now())
    and (z.valid_to is null or z.valid_to > now())
    and extensions.st_intersects(z.area,o.location)
) limit 1 \gset
with corners as (
  select i, :'lng'::float8 + (i%5-0.5)*0.001 as x,
    degrees(ln(tan(pi()/4+radians(:'lat'::float8)/2))) + (i/5-0.5)*0.001 as y
  from generate_series(0,19) i
)
select jsonb_agg(jsonb_build_array(jsonb_build_array(x,y),jsonb_build_array(x+0.001,y),
       jsonb_build_array(x+0.001,y+0.001),jsonb_build_array(x,y+0.001)) order by i) as grid from corners \gset

-- Three rows past the first 30 receive real favourite copies. Same score uses ascending UUID.
create temporary table fixture as
  select id, row_number() over (order by id) as n
  from (select gen_random_uuid() as id from generate_series(1,38)) u;
insert into public.pin_registry(pin_id,pin_kind,owner_id) select id,'normal',:'a' from fixture;
insert into public.pins(pin_id,owner_id,pin_type,visibility,name,latitude,longitude,permit_required)
  select id,:'a','normal','public','Preview '||n,:'lat',:'lng','no' from fixture;
insert into public.pin_species(pin_id,species_id,sort_order)
  select id,:public_fish,0 from fixture where n=1;
select id as first from fixture where n=38 \gset
select id as second from fixture where n=36 \gset
select id as third from fixture where n=37 \gset
select tests.authenticate_as(:'a');
select public.create_pin('Private reef', :'lat', :'lng','no',null,null,'private',array[:private_fish]) as secret \gset
select tests.authenticate_as(:'b');
select public.favorite_pin(:'second');
select public.favorite_pin(:'third');
select public.favorite_pin(:'first');
select tests.authenticate_as(:'c');
select public.favorite_pin(:'first') as copy \gset

select tests.as_anon();
select public.get_map_zone_detail(:'grid',7,0) as page \gset
select is((:'page'::jsonb->>'total')::int,38,'all visible public originals are counted');
select is((select array_agg(item->>'id' order by ord)
           from jsonb_array_elements(:'page'::jsonb->'topSpots') with ordinality t(item,ord)),
          array[:'first',:'second',:'third'],'global top three use favourite count then UUID');
select is((select spot->>'id' from public.get_map_zones(:'grid',7) where zone=0),
          :'page'::jsonb->'topSpots'->0->>'id','the existing representative is also the hover winner');
select is(jsonb_array_length(:'page'::jsonb->'spots'),30,'the ordinary area list retains its page size');
select ok(not ((:'page'::jsonb->'spots') @> jsonb_build_array(jsonb_build_object('id',:'first'::text))),
          'the top ranking includes a winner outside the first UUID page');
select ok(position(:'secret' in :'page')=0 and position(:'copy' in :'page')=0,'guest preview omits private pins and copies');
select is(jsonb_array_length(:'page'::jsonb->'species'),1,'private species do not enter the area summary');
select is((:'page'::jsonb->'species'->0->>'id')::int,:public_fish,'the public species is included');
select is(public.get_map_zone_detail(:'grid',6,0)->'topSpots','[]'::jsonb,'guest cannot obtain a ranking with private category flags');

select tests.authenticate_as(:'b');
select is(public.get_map_zone_detail(:'grid',2,0)->'topSpots','[]'::jsonb,'another account cannot request the owner’s private spot');
select tests.authenticate_as(:'a');
select is(public.get_map_zone_detail(:'grid',2,0)->'topSpots'->0->>'id',:'secret','owner can preview their private original');
select is(public.get_map_zone_detail(:'grid',7,0)->'species',:'page'::jsonb->'species','even the owner’s cluster shows only public species');

select tests.authenticate_as(:'c');
select is(public.get_map_zone_detail(:'grid',4,0)->'original',
          jsonb_build_object('creator',:'creator'::text,'favourites',2),'singleton copy may show live public attribution and count');
select tests.authenticate_as(:'a');
select public.set_pin_visibility(:'first','private');
select tests.authenticate_as(:'c');
select is(public.get_map_zone_detail(:'grid',4,0)->'original','null'::jsonb,'a private source no longer supplies live attribution or count');
select tests.as_anon();
select is(public.get_map_zone_detail(:'grid',1,0)->'topSpots'->0->>'id',:'second','the next authorized candidate wins a fresh hover');
select ok(position(:'first' in public.get_map_zone_detail(:'grid',7,0)::text)=0,'new guest data excludes the hidden original');
select tests.clear_auth();
select * from finish();
rollback;
