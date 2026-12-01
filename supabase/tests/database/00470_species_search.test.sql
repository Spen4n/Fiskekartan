-- Species search is a case-insensitive, diacritic-sensitive substring search (task 26.5, owner decision).
begin;
select plan(37);

insert into public.species (slug, scientific_name, name_sv, name_en, status) values
  ('testart', 'Testus draftus', 'Testart', 'Draft fish', 'draft');
insert into public.species_aliases (species_id, lang, alias)
  select species_id, 'sv', 'utkastfisk' from public.species where slug = 'testart';

select tests.as_anon();

-- The six owner examples (slug abborre = European perch, gadda = Northern pike).
-- Other species can match too (substring search), so these check for presence and prefix order.
select is((select slug from public.search_species('perch') limit 1), 'abborre', '"perch" lists European perch first (prefix of an alias)');
select ok((select array_agg(slug) from public.search_species('european')) @> array['abborre'], '"european" finds European perch');
select is((select slug from public.search_species('abb') limit 1), 'abborre', '"abb" lists European perch first');
select ok((select array_agg(slug) from public.search_species('borre')) @> array['abborre'], 'a mid-word query finds European perch');
select is((select slug from public.search_species('pike') limit 1), 'gadda', '"pike" lists Northern pike first');
select ok((select count(*) from public.search_species('pike') where slug = 'gadda') = 1, '"pike" finds Northern pike once');
select ok((select array_agg(slug) from public.search_species('fluviatilis')) @> array['abborre'], 'scientific names match');

-- Case and accents, in both directions.
select ok((select array_agg(slug) from public.search_species('RÖDING')) @> array['roding'], 'uppercase accented input matches');
select is_empty($$select * from public.search_species('roding')$$, 'accent-free input does not match an accented name (diacritic-sensitive)');
select ok((select array_agg(slug) from public.search_species('röding')) @> array['roding'], 'accented input matches the accented name');
select ok((select array_agg(slug) from public.search_species('ding')) @> array['roding'], 'a mid-word accented name matches');

-- p_lang narrows the aliases and names searched.
select is_empty($$select * from public.search_species('arctic', 'sv')$$, 'a Swedish-only search skips English names');
select is((select array_agg(slug) from public.search_species('arctic', 'en')), array['roding'], 'an English search finds English names');

-- Wildcards are literal, draft species are never returned, and blank input finds nothing.
select is_empty($$select * from public.search_species('%')$$, '% is literal');
select is_empty($$select * from public.search_species('_')$$, '_ is literal');
select is_empty($$select * from public.search_species('utkast')$$, 'draft species are never returned (alias match)');
select is_empty($$select * from public.search_species('  ')$$, 'a blank query returns nothing');

-- Matched language: decided from the register, not from the query letters.
select is((select matched_lang || '/' || matched_name from public.search_species('gädda') where slug = 'gadda'), 'sv/Gädda', '"gädda" matches Swedish');
select is((select matched_lang || '/' || matched_name from public.search_species('pike') where slug = 'gadda'), 'en/pike', '"pike" matches the exact English alias text (exact beats the longer name)');
select is((select matched_lang || '/' || matched_name from public.search_species('abb') where slug = 'abborre'), 'sv/Abborre', '"abb" matches Swedish');
select is((select matched_lang || '/' || matched_name from public.search_species('borre') where slug = 'abborre'), 'sv/Abborre', '"borre" matches Swedish mid-word');
select is((select matched_lang || '/' || matched_name from public.search_species('perch') where slug = 'abborre'), 'en/European perch', '"perch" matches English');
select is((select matched_lang from public.search_species('fluviatilis') where slug = 'abborre'), 'sci', 'a scientific name match is reported as sci');
select ok((select matched_name is null from public.search_species('fluviatilis') where slug = 'abborre'), 'a scientific match has no matched_name');
select is((select matched_lang || '/' || matched_name from public.search_species('GÄDDA') where slug = 'gadda'), 'sv/Gädda', 'uppercase accented input reports the language');
select is((select count(*)::int from public.search_species('GADDA') where slug = 'gadda'), 0, 'accent-free input does not find Gädda (no accent folding)');

-- matched_name is the specific name that matched (established name, or the alias text itself).
select is((select matched_name from public.search_species('ABB') where slug = 'abborre'), 'Abborre', '"ABB" shows Abborre (case-insensitive)');
select is((select count(*)::int from public.search_species('äbb') where slug = 'abborre'), 0, '"äbb" does not find European perch');
select is((select matched_name from public.search_species('gädda') where slug = 'gadda'), 'Gädda', '"gädda" finds Northern pike by its Swedish name');
select is((select matched_lang || '/' || matched_name from public.search_species('gädda') where slug = 'hornfisk'), 'sv/näbbgädda', '"gädda" finds Garfish by the alias text, not its own name');
select is((select slug from public.search_species('gädda') limit 1), 'gadda', 'a full-name match lists before a mid-word alias match');
select is((select matched_name from public.search_species('RÖDING') where slug = 'roding'), 'Röding', '"RÖDING" shows Röding');
select is((select matched_lang || '/' || matched_name from public.search_species('fjäll') where slug = 'roding'), 'sv/fjällröding', 'another alias is shown as its own text');
select is((select matched_name from public.search_species('ÅL') where slug = 'al'), 'Ål', '"ÅL" is folded to å (case-insensitive)');

-- Return shape (old columns first, then the two new ones) and grants.
select is((select pg_get_function_result('public.search_species(text,text)'::regprocedure)),
  'TABLE(species_id integer, slug text, scientific_name text, name_sv text, name_en text, matched_lang text, matched_name text)', 'old columns are kept and the match columns are added');
select ok(has_function_privilege('anon', 'public.search_species(text,text)', 'execute'), 'anon can still execute search_species');
select ok(not has_function_privilege('public', 'public.search_species(text,text)', 'execute'), 'PUBLIC cannot execute search_species');

select finish();
rollback;
