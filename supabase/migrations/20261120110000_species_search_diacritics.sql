-- Species search is case-insensitive but DIACRITIC-SENSITIVE (owner decision, task 26.5):
-- å, ä and ö are distinct letters, so "gadda" does not find Gädda and "roding" does not find Röding.
-- Earlier versions compared private.normalize_alias (lower + unaccent), which equated a/å/ä and o/ö.
--
-- Folding used on the query and on every candidate (name_en, name_sv, scientific_name, alias):
--     lower(normalize(x, NFC))
-- NFC makes "a" + combining diaeresis equal to the precomposed "ä"; lower() maps Ä/Ö/Å to ä/ö/å
-- (verified under the database default collation en_US.UTF-8, so no explicit ICU collation is used).
-- private.normalize_alias and species_aliases.alias_norm are left untouched; the search no longer
-- uses them (they stay for alias uniqueness).
--
-- Matched name (matched_lang / matched_name), best match per species, deterministic order:
--   1. relevance: exact full-name match, then prefix, then mid-word substring
--   2. established name (name_en, name_sv) before alias before scientific name
--   3. language: en, sv, other alias languages alphabetically
--   4. alias text alphabetically
-- Established name match -> that name; alias match -> the alias text itself (lang = alias lang);
-- scientific match -> matched_lang 'sci', matched_name null.
-- Species order is unchanged: a species whose best match is exact or prefix comes first (exact
-- counts as prefix, so exact-first does not change the species order), then name_en.
-- Same signature, return type, security and grants as 20261120100000.
create or replace function public.search_species(p_query text, p_lang text default null)
returns table (species_id int, slug text, scientific_name text, name_sv text, name_en text,
               matched_lang text, matched_name text)
language sql stable security definer set search_path = '' as $$
  with q as (
    select lower(normalize(btrim(coalesce(p_query, '')), NFC)) as folded
  ),
  qe as (
    select folded,
           replace(replace(replace(folded, '\', '\\'), '%', '\%'), '_', '\_') as needle
      from q
  ),
  names as (
    select s.species_id, 'en'::text as lang, 0 as kind, s.name_en as shown, s.name_en as raw
      from public.species s where p_lang is null or p_lang = 'en'
    union all
    select s.species_id, 'sv', 0, s.name_sv, s.name_sv
      from public.species s where p_lang is null or p_lang = 'sv'
    union all
    select a.species_id, a.lang, 1, a.alias, a.alias
      from public.species_aliases a where p_lang is null or a.lang = p_lang
    union all
    select s.species_id, 'sci', 2, s.scientific_name, s.scientific_name
      from public.species s
  ),
  folded_names as (
    select n.species_id, n.lang, n.kind, n.shown,
           lower(normalize(n.raw, NFC)) as n
      from names n
  ),
  hits as (
    select distinct on (f.species_id)
           f.species_id, f.lang, f.kind, f.shown,
           (f.n like qe.needle || '%' escape '\') as is_prefix
      from folded_names f, qe
     where qe.folded <> ''
       and f.n like '%' || qe.needle || '%' escape '\'
     order by f.species_id,
              case when f.n = qe.folded then 0
                   when f.n like qe.needle || '%' escape '\' then 1
                   else 2 end,
              f.kind,
              case f.lang when 'en' then 0 when 'sv' then 1 else 2 end,
              f.lang, f.shown
  )
  select s.species_id, s.slug, s.scientific_name, s.name_sv, s.name_en,
         h.lang as matched_lang,
         case when h.kind = 2 then null
              else h.shown end as matched_name
    from hits h
    join public.species s on s.species_id = h.species_id
   where s.status = 'approved'
   order by h.is_prefix desc, s.name_en, s.species_id
   limit 10
$$;

revoke execute on function public.search_species(text, text) from public, anon, authenticated;
grant execute on function public.search_species(text, text) to anon, authenticated;
