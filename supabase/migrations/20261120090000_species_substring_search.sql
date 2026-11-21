-- Species search is a case and accent insensitive SUBSTRING search (owner decision, task 26.5).
-- Matches anywhere in any alias (all languages, or only p_lang when given), name_en, name_sv or
-- scientific_name. Matches that start a name come first, then by English name. LIKE wildcards in
-- the user input are escaped. Same signature, return shape, security and grants as before.
create or replace function public.search_species(p_query text, p_lang text default null)
returns table (species_id int, slug text, scientific_name text, name_sv text, name_en text)
language sql stable security definer set search_path = '' as $$
  with q as (
    select replace(replace(replace(private.normalize_alias(btrim(coalesce(p_query, ''))),
             '\', '\\'), '%', '\%'), '_', '\_') as needle
  ),
  names as (
    select s.species_id, private.normalize_alias(s.name_en) as n
      from public.species s where p_lang is null or p_lang = 'en'
    union all
    select s.species_id, private.normalize_alias(s.name_sv)
      from public.species s where p_lang is null or p_lang = 'sv'
    union all
    select s.species_id, private.normalize_alias(s.scientific_name)
      from public.species s
    union all
    select a.species_id, a.alias_norm
      from public.species_aliases a where p_lang is null or a.lang = p_lang
  ),
  hits as (
    select n.species_id,
           bool_or(n.n like q.needle || '%' escape '\') as is_prefix
      from names n, q
     where q.needle <> ''
       and n.n like '%' || q.needle || '%' escape '\'
     group by n.species_id
  )
  select s.species_id, s.slug, s.scientific_name, s.name_sv, s.name_en
    from hits h
    join public.species s on s.species_id = h.species_id
   where s.status = 'approved'
   order by h.is_prefix desc, s.name_en, s.species_id
   limit 10
$$;

revoke execute on function public.search_species(text, text) from public, anon, authenticated;
grant execute on function public.search_species(text, text) to anon, authenticated;
