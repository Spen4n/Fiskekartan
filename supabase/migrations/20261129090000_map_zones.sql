-- Viewport zones, read-only public API. All coordinates below use longitude degrees
-- and Mercator northing in the same units, so rotated screen-cell edges stay straight.
create function private.map_point(lng float8, lat float8)
returns extensions.geometry language sql immutable strict parallel safe set search_path = '' as $$
  select extensions.st_makepoint(lng, degrees(asinh(tan(radians(greatest(-89.999999, least(89.999999, lat)))))))
$$;
create index pins_map_point_gist on public.pins using gist (private.map_point(longitude, latitude));

-- Members of adjacent cells share the exact same input vertices. Wrapped copies
-- are emitted only when a cell intersects the canonical world at +/-180.
create function private.map_cells(p_cells jsonb)
returns table (zone integer, shape extensions.geometry)
language plpgsql immutable set search_path = '' rows 24 as $$
declare
  cell jsonb; corner jsonb; points extensions.geometry[]; poly extensions.geometry;
  x float8; y float8; shift integer;
begin
  if jsonb_typeof(p_cells) is distinct from 'array' or jsonb_array_length(p_cells) <> 20 then
    raise exception 'invalid_map_cells' using errcode = '22023';
  end if;
  zone := -1;
  for cell in select value from jsonb_array_elements(p_cells) loop
    zone := zone + 1;
    if jsonb_typeof(cell) <> 'array' or jsonb_array_length(cell) <> 4 then
      raise exception 'invalid_map_cell' using errcode = '22023';
    end if;
    points := '{}';
    for corner in select value from jsonb_array_elements(cell) loop
      if jsonb_typeof(corner) <> 'array' or jsonb_array_length(corner) <> 2
        or jsonb_typeof(corner->0) <> 'number' or jsonb_typeof(corner->1) <> 'number' then
        raise exception 'invalid_map_corner' using errcode = '22023';
      end if;
      x := (corner->>0)::float8; y := (corner->>1)::float8;
      if x not between -540 and 540 or y not between -1200 and 1200 then
        raise exception 'invalid_map_corner' using errcode = '22023';
      end if;
      points := array_append(points, extensions.st_makepoint(x,y));
    end loop;
    poly := extensions.st_makepolygon(extensions.st_makeline(array_append(points,points[1])));
    if extensions.st_area(poly) = 0 then continue; end if;
    if not extensions.st_isvalid(poly) or extensions.st_xmax(poly) - extensions.st_xmin(poly) > 180 then
      raise exception 'invalid_map_cell' using errcode = '22023';
    end if;
    for shift in -1..1 loop
      if extensions.st_xmin(poly) + 360*shift <= 180 and extensions.st_xmax(poly) + 360*shift >= -180 then
        shape := extensions.st_translate(poly, 360*shift, 0);
        return next;
      end if;
    end loop;
  end loop;
end $$;

-- The sole candidate relation for ranking, counts, species and member pagination.
-- A shared boundary is assigned once, to the lowest screen-cell number. On a
-- detail request only the selected cell searches the pin index.
create function private.map_candidates(p_cells jsonb, p_filter int, p_zone int)
returns table (zone int, pin_id uuid, score int, public_normal boolean)
language sql stable set search_path = '' as $$
  with cells as materialized (select * from private.map_cells(p_cells)),
       viewer as (select auth.uid() as uid)
  select distinct on (p.pin_id) c.zone, p.pin_id,
         case when p.pin_type = 'normal' and p.visibility = 'public' then r.favorite_count else 0 end,
         p.pin_type = 'normal' and p.visibility = 'public'
    from cells c
    join public.pins p on extensions.st_covers(c.shape, private.map_point(p.longitude,p.latitude))
    join public.pin_registry r on r.pin_id = p.pin_id
    join public.profiles pr on pr.user_id = p.owner_id
    join auth.users u on u.id = p.owner_id
    cross join viewer v
   where r.admin_removed_at is null and r.deleted_at is null
     and pr.deletion_requested_at is null and u.email_confirmed_at is not null
     and p_filter between 1 and 7
     and (((p_filter & 1) <> 0 and p.pin_type = 'normal' and p.visibility = 'public')
       or (p.owner_id = v.uid and (
            ((p_filter & 2) <> 0 and p.pin_type = 'normal' and p.visibility = 'private')
         or ((p_filter & 4) <> 0 and (p.pin_type = 'favorite' or p.is_favorite)))))
     and (p_zone is null or (c.zone = p_zone and not exists (
       select 1 from cells earlier where earlier.zone < c.zone
       and extensions.st_covers(earlier.shape, private.map_point(p.longitude,p.latitude)))))
   order by p.pin_id, c.zone
$$;

-- Internal projection, used only for an already-authorized representative.
create function private.map_spot(p_id uuid, p_score int)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id',p.pin_id,'name',p.name,'longitude',p.longitude,'latitude',p.latitude,
    'permitRequired',p.permit_required,'visibility',p.visibility,'pinType',p.pin_type,
    'isOwn',coalesce(p.owner_id = auth.uid(),false),'popularity',p_score,
    'creator',case when p.pin_type = 'normal' then pr.username end,
    'design',case when p.pin_type = 'favorite' then p.pin_design_snapshot else d.design_data end)
    from public.pins p join public.profiles pr on pr.user_id = p.owner_id
    left join public.user_pin_designs d on d.user_id = p.owner_id where p.pin_id = p_id
$$;

-- No candidate LIMIT. Only the winning, eligible row of each occupied zone crosses the API.
create function public.get_map_zones(p_cells jsonb, p_filter int default 7)
returns table (zone int, total bigint, spot jsonb)
language sql stable security definer set search_path = '' as $$
  with ranked as (
    select c.*, count(*) over (partition by c.zone) as n,
           row_number() over (partition by c.zone order by c.score desc,c.pin_id) as position
      from private.map_candidates(p_cells,p_filter,null) c)
  select r.zone, r.n, private.map_spot(r.pin_id,r.score) from ranked r
   where r.position = 1 order by r.zone
$$;

-- UUID keyset page (30 + lookahead). A single JSON result avoids any PostgREST
-- row cap on the species union. No snapshot of a previous caller/page is trusted.
create function public.get_map_zone_detail(p_cells jsonb, p_filter int, p_zone int, p_after uuid default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  with members as materialized (select * from private.map_candidates(p_cells,p_filter,p_zone)
                                 where p_zone between 0 and 19),
  leader as (select * from members order by score desc,pin_id limit 1),
  page as materialized (select m.pin_id from members m where p_after is null or m.pin_id > p_after
                         order by m.pin_id limit 31),
  shown as (select pin_id from page order by pin_id limit 30),
  fish as (select distinct ps.species_id from members m join public.pin_species ps using(pin_id)
            where m.public_normal)
  select jsonb_build_object(
    'total',(select count(*) from members),
    'leader',(select private.map_spot(pin_id,score) from leader),
    'spots',coalesce((select jsonb_agg(jsonb_build_object('id',p.pin_id,'name',p.name,'isOwn',
                  coalesce(p.owner_id = auth.uid(),false),'visibility',p.visibility) order by p.pin_id)
                from shown join public.pins p using(pin_id)),'[]'::jsonb),
    'next',(select pin_id from shown where (select count(*) from page) > 30 order by pin_id desc limit 1),
    'species',coalesce((select jsonb_agg(jsonb_build_object('id',s.species_id,'slug',s.slug,
              'scientificName',s.scientific_name,'nameSv',s.name_sv,'nameEn',s.name_en) order by s.species_id)
              from fish join public.species s using(species_id) where s.status = 'approved'),'[]'::jsonb))
$$;

revoke all on function private.map_point(float8,float8), private.map_cells(jsonb),
  private.map_candidates(jsonb,int,int), private.map_spot(uuid,int) from public, anon, authenticated;
revoke all on function public.get_map_zones(jsonb,int), public.get_map_zone_detail(jsonb,int,int,uuid)
  from public, anon, authenticated;
grant execute on function public.get_map_zones(jsonb,int), public.get_map_zone_detail(jsonb,int,int,uuid)
  to anon, authenticated;
