-- Compendium publication readiness. A published profile is either 'approved'
-- (cleared for publication, facts not separately checked) or 'verified' (facts
-- checked by a named method). Reviewer names stay in the editorial catalogue and
-- are never stored or exposed here.
alter table private.compendium_publications
  alter column facts_reviewed_on drop not null;
alter table private.compendium_publications
  add column if not exists readiness text not null default 'approved',
  add column if not exists fact_review_method text,
  add column if not exists published_on date;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'private.compendium_publications'::regclass
                 and conname = 'compendium_publications_readiness_check') then
    alter table private.compendium_publications
      add constraint compendium_publications_readiness_check check (readiness in ('approved','verified'));
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'private.compendium_publications'::regclass
                 and conname = 'compendium_publications_verified_facts') then
    alter table private.compendium_publications
      add constraint compendium_publications_verified_facts check (
        readiness <> 'verified'
        or (facts_reviewed_on is not null and fact_review_method is not null and btrim(fact_review_method) <> ''));
  end if;
end $$;

-- Same signature and grants as before; adds readiness. No reviewer names.
create or replace function public.get_compendium_profile(p_species_id integer)
returns jsonb language sql stable security definer set search_path='' as $$
  select to_jsonb(i) || jsonb_build_object('facts',p.facts,'description',p.description,
    'distributionHabitat',p.distribution_habitat,'preferredBaits',p.preferred_baits,
    'sources',p.sources,'artwork',p.artwork,'readiness',p.readiness,
    'factsReviewedOn',p.facts_reviewed_on,'artReviewedOn',p.art_reviewed_on)
  from private.compendium_index i join private.compendium_publications p using(species_id)
  where i.species_id=p_species_id
$$;
revoke all on function public.get_compendium_profile(integer) from public,anon,authenticated;
grant execute on function public.get_compendium_profile(integer) to anon,authenticated;
