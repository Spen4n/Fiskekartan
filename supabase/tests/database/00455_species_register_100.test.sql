-- Compendium B2: the 100-species register (registration only, no publication).
begin;
select plan(15);

select is((select count(*)::int from public.species where status = 'approved'), 100, 'exactly 100 approved species');
select is((select count(*)::int from public.species), 100, 'no species outside the approved 100');
select is_empty($$
  select v.id from (values
    (1,'abborre','Perca fluviatilis'),(2,'gadda','Esox lucius'),(3,'gos','Sander lucioperca'),
    (4,'oring','Salmo trutta'),(5,'lax','Salmo salar'),(6,'roding','Salvelinus alpinus'),
    (7,'harr','Thymallus thymallus'),(8,'sik','Coregonus lavaretus'),(9,'siklaja','Coregonus albula'),
    (10,'lake','Lota lota'),(11,'mort','Rutilus rutilus'),(12,'braxen','Abramis brama'),
    (13,'sutare','Tinca tinca'),(14,'ruda','Carassius carassius'),(15,'karp','Cyprinus carpio'),
    (16,'id','Leuciscus idus'),(17,'sarv','Scardinius erythrophthalmus'),(18,'bjorkna','Blicca bjoerkna'),
    (19,'asp','Leuciscus aspius'),(20,'al','Anguilla anguilla'),(21,'regnbage','Oncorhynchus mykiss'),
    (22,'torsk','Gadus morhua'),(23,'makrill','Scomber scombrus'),(24,'sill','Clupea harengus'),
    (25,'hornfisk','Belone belone'),(26,'skrubbskadda','Platichthys flesus'),(27,'vitling','Merlangius merlangus')
  ) as v(id, slug, sci)
  where not exists (select 1 from public.species s
                    where s.species_id = v.id and s.slug = v.slug and s.scientific_name = v.sci)$$,
  'ids 1 to 27 keep their slugs and scientific names');
select is((select array_agg(species_id order by species_id) from public.species where species_id > 27),
          (select array_agg(g order by g) from generate_series(28, 100) g), 'ids 28 to 100 are present and contiguous');
select is((select count(distinct scientific_name)::int from public.species), 100, 'scientific names are unique');
select is((select count(distinct slug)::int from public.species), 100, 'slugs are unique');
select is((select count(distinct (authority, taxon_key))::int from private.compendium_taxa), 100, 'taxon keys are unique, 100 in total');
select is_empty($$select species_id from public.species s where not exists
  (select 1 from private.compendium_taxa t where t.species_id = s.species_id and t.authority = 'gbif')$$,
  'every species has a GBIF taxon key');
select is_empty($$select species_id from public.species s
  where not exists (select 1 from public.species_aliases a where a.species_id = s.species_id and a.lang = 'sv' and a.alias = s.name_sv)
     or not exists (select 1 from public.species_aliases a where a.species_id = s.species_id and a.lang = 'en' and a.alias = s.name_en)$$,
  'every species has its Swedish and English name as aliases');
select is((select count(*)::int from public.species_aliases where species_id > 27), 146, 'new species have exactly the two name aliases');
select is((select count(*)::int from private.compendium_publications where species_id > 27), 0, 'registration publishes no profile for the new species');

select tests.as_anon();
select is((select species_id from public.search_species(U&'benl\00F6ja') limit 1), 28, 'Swedish name search finds a new species');
select is((select species_id from public.search_species('Bleak') limit 1), 28, 'English name search finds a new species');
select is((select species_id from public.search_species('Alburnus alburnus') limit 1), 28, 'scientific name search finds a new species');
select tests.clear_auth();
select ok((select coalesce(last_value, 0) >= 100 from pg_sequences where schemaname = 'public' and sequencename = 'species_species_id_seq'),
          'the identity sequence continues after 100');
select * from finish();
rollback;
