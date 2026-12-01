-- Species seed tests (task 10.2).
begin;
select plan(9);
select is((select count(*)::int from public.species where status = 'approved'), 100, 'the 100 approved species are registered');
select is((select count(*)::int from public.species), 100, 'the register holds exactly 100 species');
select is_empty($$select species_id from public.species s where not exists (select 1 from public.species_aliases a where a.species_id = s.species_id and a.lang = 'sv' and a.alias = s.name_sv)$$, 'every Swedish name is an alias');
select is_empty($$select species_id from public.species s where not exists (select 1 from public.species_aliases a where a.species_id = s.species_id and a.lang = 'en' and a.alias = s.name_en)$$, 'every English name is an alias');
select is((select count(distinct scientific_name)::int from public.species), (select count(*)::int from public.species), 'every scientific name is unique');
select tests.as_anon();
select is((select slug from public.search_species('abb') limit 1), 'abborre', '"abb" finds Abborre first');
select is((select array_agg(slug) from public.search_species('strömming')), array['sill'], 'extra aliases are searchable');
select is((select slug from public.search_species(U&'\00F6ring') limit 1), 'oring', 'accented search finds Öring first');
select is((select scientific_name from public.species where slug = 'gadda'), 'Esox lucius', 'scientific names are stored as approved');
select tests.clear_auth();
select * from finish();
rollback;