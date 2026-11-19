-- Species seed tests (task 10.2).
begin;
select plan(9);
select is((select count(*)::int from public.species where status = 'approved'), 27, 'the 27 approved species are seeded');
select ok((select count(*) between 20 and 30 from public.species), 'seed size is within 20 to 30');
select is_empty($$select species_id from public.species s where not exists (select 1 from public.species_aliases a where a.species_id = s.species_id and a.lang = 'sv' and a.alias = s.name_sv)$$, 'every Swedish name is an alias');
select is_empty($$select species_id from public.species s where not exists (select 1 from public.species_aliases a where a.species_id = s.species_id and a.lang = 'en' and a.alias = s.name_en)$$, 'every English name is an alias');
select is((select count(distinct scientific_name)::int from public.species), (select count(*)::int from public.species), 'every scientific name is unique');
select tests.as_anon();
select is((select array_agg(slug) from public.search_species('abb')), array['abborre'], '"abb" finds Abborre');
select is((select array_agg(slug) from public.search_species('strömming')), array['sill'], 'extra aliases are searchable');
select is((select array_agg(slug) from public.search_species('oring')), array['oring'], 'accent-free search finds Öring');
select is((select scientific_name from public.species where slug = 'gadda'), 'Esox lucius', 'scientific names are stored as approved');
select tests.clear_auth();
select * from finish();
rollback;