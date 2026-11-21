-- Species search also reports WHICH language matched (owner decision, task 26.5), so the app can
-- show the matched name as the headline. Matching, filters, ordering, limit, security and grants are
-- the same as in 20261120090000. Two columns are added at the end of the result:
--   matched_lang  'en', 'sv', another alias language (e.g. 'de'), or 'sci' for a scientific name.
--   matched_name  the established name in that language (name_en / name_sv), the matching alias
--                 text for other languages, or null for 'sci'.
-- Per species the best match is chosen from the register: a name that STARTS with the query beats
-- a mid-word match; among equal matches the order is en, sv, other alias languages
-- alphabetically, then sci. The species order (prefix first, then name_en) is unchanged because a
-- species counts as a prefix hit exactly when its best match is a prefix match.
-- The return type changes, so the function is dropped and created again, and the grants are
-- applied again explicitly.
drop function public.search_species(text, text);

create function public.search_species(p_query text, p_lang text default null)
returns table (species_id int, slug text, scientific_name text, name_sv text, name_en text,
               matched_lang text, matched_name text)
language sql stable security definer set search_path = '' as $$
  with q as (
    select replace(replace(replace(private.normalize_alias(btrim(coalesce(p_query, ''))),
             '\', '\\'), '%', '\%'), '_', '\_') as needle
  ),
  names as (
    select s.species_id, 'en'::text as lang, private.normalize_alias(s.name_en) as n, s.name_en as shown
      from public.species s where p_lang is null or p_lang = 'en'
    union all
    select s.species_id, 'sv', private.normalize_alias(s.name_sv), s.name_sv
      from public.species s where p_lang is null or p_lang = 'sv'
    union all
    select s.species_id, 'sci', private.normalize_alias(s.scientific_name), s.scientific_name
      from public.species s
    union all
    select a.species_id, a.lang, a.alias_norm, a.alias
      from public.species_aliases a where p_lang is null or a.lang = p_lang
  ),
  hits as (
    select distinct on (n.species_id)
           n.species_id, n.lang, n.shown,
           (n.n like q.needle || '%' escape '\') as is_prefix
      from names n, q
     where q.needle <> ''
       and n.n like '%' || q.needle || '%' escape '\'
     order by n.species_id,
              (n.n like q.needle || '%' escape '\') desc,
              case n.lang when 'en' then 0 when 'sv' then 1 when 'sci' then 3 else 2 end,
              n.lang, n.shown
  )
  select s.species_id, s.slug, s.scientific_name, s.name_sv, s.name_en,
         h.lang as matched_lang,
         case h.lang when 'en' then s.name_en
                     when 'sv' then s.name_sv
                     when 'sci' then null
                     else h.shown end as matched_name
    from hits h
    join public.species s on s.species_id = h.species_id
   where s.status = 'approved'
   order by h.is_prefix desc, s.name_en, s.species_id
   limit 10
$$;

revoke execute on function public.search_species(text, text) from public, anon, authenticated;
grant execute on function public.search_species(text, text) to anon, authenticated;
