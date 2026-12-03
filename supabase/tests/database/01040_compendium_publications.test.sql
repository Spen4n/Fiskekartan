-- Disposable data, rolled back even when the catalogue already has real articles.
begin;
select plan(31);
select is((select count(*) from private.compendium_taxa t join public.species s using(species_id)
  where (s.slug,t.authority,t.taxon_key) in (('gadda','gbif','2346633'),('roding','gbif','4284021'),('torsk','gbif','8084280'))),
  3::bigint,'the existing pilot register identities are known before the first publication');
insert into public.species(slug,name_en,name_sv,scientific_name,status) values
 ('b1-tap-a','Test A','Test A','B1 tap A','approved'),
 ('b1-tap-b','Test B','Test B','B1 tap B','approved'),
 ('b1-tap-held','Held','Held','B1 tap C','approved'),('b1-tap-draft','Draft','Draft','B1 tap D','draft');
select species_id as a from public.species where slug='b1-tap-a' \gset
select species_id as b from public.species where slug='b1-tap-b' \gset
select species_id as held from public.species where slug='b1-tap-held' \gset
select species_id as draft from public.species where slug='b1-tap-draft' \gset
insert into private.compendium_publications(species_id,revision,fingerprint,has_swedish_name,facts_reviewed_on,art_reviewed_on,
 facts,description,distribution_habitat,preferred_baits,sources,artwork)
select species_id,1,repeat('a',64),false,current_date,current_date,
 '{"sizeWeight":{},"family":{},"diet":{},"habitat":{}}','Synthetic description','Test distribution','[]','[{"title":"Test source"}]',
 jsonb_build_object('desktop',jsonb_build_object('path','compendium/images/'||repeat('a',64)||'.webp'),'focus','[0.5,0.3]'::jsonb)
from public.species where species_id in (:a,:b,:draft);
insert into public.species_aliases(species_id,lang,alias,is_preferred) values (:a,'de','Testfisch',true),(:a,'en','Alias A',false);
insert into private.compendium_regions values (:a,'europe'),(:a,'asia');
insert into private.compendium_waters values (:a,'freshwater'),(:a,'saltwater');
select throws_ok(format('insert into private.compendium_regions values (%s,''global'')',:a),'23514',null,'Global is a UI filter');
select throws_ok(format('insert into private.compendium_waters values (%s,''both'')',:a),'23514',null,'Both is a UI filter');
select throws_ok(format('insert into public.species_aliases(species_id,lang,alias,is_preferred) values (%s,''de'',''Andere'',true)',:a),
 '23505',null,'one preferred name per language');
update private.compendium_publications set readiness='verified',fact_review_method='Synthetic fact check' where species_id=:b;
select throws_ok(format('update private.compendium_publications set facts_reviewed_on=null where species_id=%s',:b),'23514',null,'verified needs a fact-check date');
select throws_ok(format('update private.compendium_publications set fact_review_method=''  '' where species_id=%s',:b),'23514',null,'verified needs a non-empty fact-check method');
select throws_ok(format('update private.compendium_publications set readiness=''reviewed'' where species_id=%s',:b),'23514',null,'only approved and verified exist');
select lives_ok(format('update private.compendium_publications set facts_reviewed_on=null where species_id=%s',:a),'approved allows a missing facts review');set local role anon;
select is((select species_id from public.list_compendium_species(:a-1,1)),:a,'guest can browse a publication');
select is((select species_id from public.list_compendium_species(:a,1)),:b,'keyset pagination');
select is(public.get_compendium_profile(:held),null::jsonb,'registered species without publication hidden');
select is(public.get_compendium_profile(:draft),null::jsonb,'unapproved register status hides an existing article');
select is(public.get_compendium_profile(-17),null::jsonb,'unknown and unpublished have the same response');
select is((select count(*) from public.list_compendium_species(:b,200) where species_id in (:held,:draft)),0::bigint,'index omits unpublished profiles');
select is(public.get_compendium_profile(:a)#>>'{names,de}','Testfisch','published translation');
select ok(not ((public.get_compendium_profile(:a)->'names') ? 'sv'),'missing translation allows English fallback');
select is(public.get_compendium_profile(:a)->'regions','["asia","europe"]'::jsonb,'two regions share one identity');
select is(public.get_compendium_profile(:a)->'water_types','["freshwater","saltwater"]'::jsonb,'two habitats share one identity');
select ok((public.get_compendium_profile(:a)->'aliases') @> '[{"lang":"en","name":"Alias A"}]'::jsonb,'registered aliases in index');
select ok(not (public.get_compendium_profile(:a) ?| array['fingerprint','reviewer','owner_id','pin_id','taxon_key']),'internal and pin fields excluded');
select is(public.get_compendium_profile(:a)->>'readiness','approved','approved readiness is exposed');
select is(public.get_compendium_profile(:a)->'factsReviewedOn','null'::jsonb,'approved without a facts review has no fact-check date');
select is(public.get_compendium_profile(:b)->>'readiness','verified','verified readiness is exposed');
select is(public.get_compendium_profile(:b)->>'factsReviewedOn',current_date::text,'verified exposes its fact-check date');
select ok(not (public.get_compendium_profile(:b) ?| array['by','method','factReviewMethod','fact_review_method','published_on','publishedOn']),'reviewer and method details are not exposed');select throws_ok('select * from private.compendium_publications','42501',null,'guest cannot read editorial storage directly');
select throws_ok('select * from private.compendium_taxa','42501',null,'guest cannot access editorial taxon mapping');
select ok(not has_table_privilege('anon','public.species','insert'),'guest cannot create a species');
reset role;
set local role authenticated;
select ok(public.get_compendium_profile(:b) is not null,'members can read releases');
select is(public.get_compendium_profile(:draft),null::jsonb,'members cannot read drafts');
select throws_ok('delete from private.compendium_publications','42501',null,'membership does not grant publication rights');
reset role;
select * from finish();
rollback;
