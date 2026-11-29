-- Add optional preview fields to the existing read. CREATE OR REPLACE retains its grants.
-- Candidate eligibility, score, species visibility and UUID pagination come from FL2.
create or replace function public.get_map_zone_detail(p_cells jsonb, p_filter int, p_zone int, p_after uuid default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  with members as materialized (select * from private.map_candidates(p_cells,p_filter,p_zone)
                                 where p_zone between 0 and 19),
  ranked as materialized (select pin_id, score from members order by score desc, pin_id limit 3),
  leader as (select * from ranked order by score desc, pin_id limit 1),
  -- Copies may show current attribution only if their original is still readable.
  original as (
    select info.owner_username, info.favorite_count from leader l
    join public.pins p on p.pin_id = l.pin_id
    cross join lateral public.get_pin_owner_info(array[coalesce(p.original_pin_id,p.pin_id)]) info
    where p_after is null and (select count(*) from ranked) = 1),
  page as materialized (select m.pin_id from members m where p_after is null or m.pin_id > p_after
                         order by m.pin_id limit 31),
  shown as (select pin_id from page order by pin_id limit 30),
  fish as (select distinct ps.species_id from members m join public.pin_species ps using(pin_id)
            where m.public_normal)
  select jsonb_build_object(
    'total',(select count(*) from members),
    'leader',(select private.map_spot(pin_id,score) from leader),
    'topSpots',coalesce((select jsonb_agg(jsonb_build_object('id',p.pin_id,'name',p.name)
        order by r.score desc,r.pin_id) from ranked r join public.pins p using(pin_id)), '[]'::jsonb),
    'original',(select jsonb_build_object('creator',owner_username,'favourites',favorite_count) from original),
    'spots',coalesce((select jsonb_agg(jsonb_build_object('id',p.pin_id,'name',p.name,'isOwn',
                  coalesce(p.owner_id = auth.uid(),false),'visibility',p.visibility) order by p.pin_id)
                from shown join public.pins p using(pin_id)),'[]'::jsonb),
    'next',(select pin_id from shown where (select count(*) from page) > 30 order by pin_id desc limit 1),
    'species',coalesce((select jsonb_agg(jsonb_build_object('id',s.species_id,'slug',s.slug,
              'scientificName',s.scientific_name,'nameSv',s.name_sv,'nameEn',s.name_en) order by s.species_id)
              from fish join public.species s using(species_id) where s.status = 'approved'),'[]'::jsonb))
$$;
