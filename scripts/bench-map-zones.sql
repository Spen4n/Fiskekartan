-- psql -v ON_ERROR_STOP=1 -v sample_size=100000 -f ...  (isolated local test DB).
-- Includes one dense public zone plus worldwide scatter and private points.
-- No fixture survives the transaction. Requires the pgTAP user helper.
\set ON_ERROR_STOP on
\if :{?sample_size}
\else
\set sample_size 10000
\endif
begin;
set local statement_timeout = '180s';
select tests.create_user('zones-bench@example.test',true,'ZoneBench') as owner \gset
select setseed(0.42);
create temporary table bench_points as
  select gen_random_uuid() id, i,
    case when i%3=0 then 130.1+random()*0.03 else -179+random()*358 end as lng,
    case when i%3=0 then 0.25+random()*0.03 else -75+random()*150 end as lat
  from generate_series(1,least(100000,greatest(1000,:sample_size::int))) i;
insert into public.pin_registry(pin_id,pin_kind,owner_id) select id,'normal',:'owner' from bench_points;
insert into public.pins(pin_id,owner_id,pin_type,visibility,name,longitude,latitude,permit_required)
 select id,:'owner','normal',case when i%5=0 then 'private' else 'public' end,'Bench '||i,lng,lat,'no' from bench_points;
-- Collect statistics for the query planner in the disposable DB.
analyze public.pins;
analyze public.pin_registry;
select jsonb_agg(jsonb_build_array(jsonb_build_array(x,y),jsonb_build_array(x+1,y),
       jsonb_build_array(x+1,y+1),jsonb_build_array(x,y+1)) order by i) as grid
 from (select i,130+i%5 x,i/5 y from generate_series(0,19) i) cells \gset
-- Diagnostic for the indexable spatial join. The next two plans time the actual RPCs.
explain (analyze,buffers) select count(*) from private.map_cells(:'grid') c join public.pins p
  on extensions.st_covers(c.shape,private.map_point(p.longitude,p.latitude));
select tests.as_anon();
explain (analyze,buffers) select * from public.get_map_zones(:'grid',1);
explain (analyze,buffers) select public.get_map_zone_detail(:'grid',1,0,null);
select count(*) as representatives, sum(total) as visible_public_spots from public.get_map_zones(:'grid',1);
rollback;
