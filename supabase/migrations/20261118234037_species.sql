-- Step C (task 7.1): central species register (Baseline 4.2). No country
-- field, so the register is not tied to Sweden (Requirements 12.13, 12.14).
-- Species and aliases are written by migrations only.

-- Lower-case, accent-free form used for prefix search ("Åbborre" -> "abborre").
create function private.normalize_alias(p text)
returns text language sql immutable parallel safe set search_path = '' as $$
  select lower(extensions.unaccent('extensions.unaccent'::regdictionary, p))
$$;

create table public.species (
  species_id integer generated always as identity primary key,
  slug text not null unique check (slug ~ '^[a-z0-9-]+$'),
  scientific_name text not null unique,
  name_sv text not null,
  name_en text not null,
  status text not null default 'draft' check (status in ('draft', 'approved'))
);

create table public.species_aliases (
  species_id integer not null references public.species on delete cascade,
  lang text not null check (lang ~ '^[a-z]{2}$'),
  alias text not null check (btrim(alias) <> ''),
  alias_norm text generated always as (private.normalize_alias(alias)) stored,
  primary key (species_id, lang, alias)
);
create index species_aliases_prefix on public.species_aliases (alias_norm text_pattern_ops);

-- At most 15 species per pin through sort_order 0 to 14 (Requirement 12.5).
create table public.pin_species (
  pin_id uuid not null references public.pins on delete cascade,
  species_id integer not null references public.species,
  sort_order smallint not null check (sort_order between 0 and 14),
  primary key (pin_id, species_id),
  unique (pin_id, sort_order) deferrable initially deferred
);
create index pin_species_species on public.pin_species (species_id);

alter table public.species enable row level security;
alter table public.species_aliases enable row level security;
alter table public.pin_species enable row level security;

create policy species_approved_read on public.species for select to anon, authenticated
  using (status = 'approved');
create policy species_aliases_approved_read on public.species_aliases for select to anon, authenticated
  using (exists (select 1 from public.species s where s.species_id = species_aliases.species_id and s.status = 'approved'));
-- Visible when the pin is visible (the pins policies apply inside the subquery).
create policy pin_species_read on public.pin_species for select to anon, authenticated
  using (exists (select 1 from public.pins p where p.pin_id = pin_species.pin_id));

grant select on public.species, public.species_aliases, public.pin_species to anon, authenticated;