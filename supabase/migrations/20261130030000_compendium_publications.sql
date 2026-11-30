-- Compendium B1. Drafts stay in the editorial workspace. Pin links retain the
-- same public.species identity, even before a species has a published profile.
alter table public.species_aliases
  add column is_preferred boolean not null default false,
  add constraint species_alias_preferred_translation check (not is_preferred or lang not in ('en','sv'));
create unique index species_one_preferred_translation on public.species_aliases(species_id,lang) where is_preferred;

create table private.compendium_taxa (
  species_id integer primary key references public.species on delete cascade,
  authority text not null check (btrim(authority) <> ''),
  taxon_key text not null check (btrim(taxon_key) <> ''),
  unique (authority,taxon_key)
);
-- The 27 registry keys documented in 20261119005326_species_seed.sources.md.
-- Exact slug and scientific-name matches only. No article is published here.
insert into private.compendium_taxa(species_id,authority,taxon_key)
select s.species_id,'gbif',t.taxon_key
from (values
  ('abborre', 'Perca fluviatilis', '8140485'),
  ('gadda', 'Esox lucius', '2346633'),
  ('gos', 'Sander lucioperca', '2382155'),
  ('oring', 'Salmo trutta', '8215487'),
  ('lax', 'Salmo salar', '7595433'),
  ('roding', 'Salvelinus alpinus', '4284021'),
  ('harr', 'Thymallus thymallus', '5203999'),
  ('sik', 'Coregonus lavaretus', '2351211'),
  ('siklaja', 'Coregonus albula', '2351027'),
  ('lake', 'Lota lota', '2415460'),
  ('mort', 'Rutilus rutilus', '2359706'),
  ('braxen', 'Abramis brama', '9809222'),
  ('sutare', 'Tinca tinca', '2362524'),
  ('ruda', 'Carassius carassius', '2366645'),
  ('karp', 'Cyprinus carpio', '4286975'),
  ('id', 'Leuciscus idus', '4409643'),
  ('sarv', 'Scardinius erythrophthalmus', '2362635'),
  ('bjorkna', 'Blicca bjoerkna', '2359471'),
  ('asp', 'Leuciscus aspius', '5851603'),
  ('al', 'Anguilla anguilla', '5212973'),
  ('regnbage', 'Oncorhynchus mykiss', '5204019'),
  ('torsk', 'Gadus morhua', '8084280'),
  ('makrill', 'Scomber scombrus', '2374149'),
  ('sill', 'Clupea harengus', '8351946'),
  ('hornfisk', 'Belone belone', '2369178'),
  ('skrubbskadda', 'Platichthys flesus', '2409330'),
  ('vitling', 'Merlangius merlangus', '2415788')
) as t(slug,scientific_name,taxon_key)
join public.species s on s.slug=t.slug and s.scientific_name=t.scientific_name;

create table private.compendium_publications (
  species_id integer primary key references public.species(species_id),
  revision integer not null check (revision > 0),
  fingerprint text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
  has_swedish_name boolean not null,
  facts_reviewed_on date not null,
  art_reviewed_on date not null,
  facts jsonb not null check (jsonb_typeof(facts) = 'object' and facts ?& array['sizeWeight','family','diet','habitat']),
  description text not null check (btrim(description) <> ''),
  distribution_habitat text not null check (btrim(distribution_habitat) <> ''),
  preferred_baits jsonb not null check (jsonb_typeof(preferred_baits) = 'array'),
  sources jsonb not null check (jsonb_typeof(sources) = 'array' and sources <> '[]'::jsonb),
  artwork jsonb not null check (jsonb_typeof(artwork) = 'object' and artwork ?& array['desktop','focus']
    and jsonb_typeof(artwork->'desktop') = 'object' and (artwork->'desktop') ? 'path'
    and coalesce(artwork #>> '{desktop,path}', '') ~ '^compendium/images/[0-9a-f]{64}[.]webp$')
);
create table private.compendium_regions (
  species_id integer not null references private.compendium_publications on delete cascade,
  region text not null check (region in ('europe','asia','africa','north-america','south-america','oceania','antarctica')),
  primary key (species_id,region)
);
create table private.compendium_waters (
  species_id integer not null references private.compendium_publications on delete cascade,
  water_type text not null check (water_type in ('freshwater','saltwater')),
  primary key (species_id,water_type)
);

-- The two read functions share a projection containing public species fields only.
create view private.compendium_index as
select s.species_id,s.slug,s.scientific_name,p.revision,
       jsonb_strip_nulls(jsonb_build_object('en',s.name_en,'sv',case when p.has_swedish_name then s.name_sv end)) ||
         coalesce((select jsonb_object_agg(a.lang,a.alias) from public.species_aliases a
                   where a.species_id=s.species_id and a.is_preferred),'{}'::jsonb) as names,
       coalesce((select jsonb_agg(jsonb_build_object('lang',a.lang,'name',a.alias) order by a.lang,a.alias)
                 from public.species_aliases a where a.species_id=s.species_id),'[]'::jsonb) as aliases,
       array(select r.region from private.compendium_regions r where r.species_id=s.species_id order by r.region) as regions,
       array(select w.water_type from private.compendium_waters w where w.species_id=s.species_id order by w.water_type) as water_types
from public.species s join private.compendium_publications p using(species_id)
where s.status='approved';
revoke all on private.compendium_taxa,private.compendium_publications,private.compendium_regions,
  private.compendium_waters,private.compendium_index from public,anon,authenticated;

create function public.list_compendium_species(p_after integer default 0,p_limit integer default 100)
returns table (species_id integer,slug text,scientific_name text,revision integer,names jsonb,aliases jsonb,regions text[],water_types text[])
language sql stable security definer set search_path='' as $$
  select i.* from private.compendium_index i where i.species_id>coalesce(p_after,0)
  order by i.species_id limit least(200,greatest(1,coalesce(p_limit,100)))
$$;
create function public.get_compendium_profile(p_species_id integer)
returns jsonb language sql stable security definer set search_path='' as $$
  select to_jsonb(i) || jsonb_build_object('facts',p.facts,'description',p.description,
    'distributionHabitat',p.distribution_habitat,'preferredBaits',p.preferred_baits,
    'sources',p.sources,'artwork',p.artwork,'factsReviewedOn',p.facts_reviewed_on,'artReviewedOn',p.art_reviewed_on)
  from private.compendium_index i join private.compendium_publications p using(species_id)
  where i.species_id=p_species_id
$$;
revoke all on function public.list_compendium_species(integer,integer),public.get_compendium_profile(integer) from public,anon,authenticated;
grant execute on function public.list_compendium_species(integer,integer),public.get_compendium_profile(integer) to anon,authenticated;
