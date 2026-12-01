# Species register, 100 species (Compendium B2)

Migration: `supabase/migrations/20261201090000_species_register_100.sql`.
Generator: `scripts/compendium/generate-register-migration.mjs`.
Tests: `supabase/tests/database/00455_species_register_100.test.sql`.

## Registration is not publication

The migration adds 73 species to `public.species` as `approved`, so they can be selected on pins and found by `search_species`. It writes no rows to `private.compendium_publications`. Every profile stays a draft until a separate publication step with the B1 importer. No synonyms are added. The only aliases are `name_sv` and `name_en` (`is_preferred` false, as for the original 27).

## Id strategy

- Ids 1 to 27 are the existing species and do not change.
- Ids 28 to 100 go to the 73 new species, ordered by scientific name (plain binary string comparison, so `Alburnus alburnus` is 28).
- Ids are written explicitly with `overriding system value`. The identity sequence is then set to 100, so the next generated id is 101. The sequence is never moved backwards.
- Review ids in the private catalogue (`-GBIF key`) are not used.

The mapping id, slug, scientific name, GBIF key, Swedish name and English name for ids 28 to 100 is the `values` list in the migration. Ids 1 to 27 are in the seed and B1 migrations. New slugs carry the `eu-` prefix used in the private catalogue, so the B1 importer matches them by slug.

## Safeguards

- The generator reads only slug, scientific name, GBIF key and the Swedish and English names. The catalogue path comes from `--catalogue <dir>` or `FISKEKARTAN_PRIVATE_CATALOGUE` and is not written to the output.
- It checks that slugs, scientific names and GBIF keys are unique, recognises exactly the 27 existing species by all three identifiers, and stops on a partial match (for example the same scientific name with a different slug).
- The migration stops with an exception if an id, slug, scientific name or taxon key already exists with different data. A row that already exists with identical data is skipped. It also checks that exactly 100 approved species exist at the end.

Regenerate or check (output is deterministic):

```powershell
node scripts/compendium/generate-register-migration.mjs --catalogue <private catalogue dir> --check
node scripts/compendium/generate-register-migration.mjs --catalogue <private catalogue dir>
```

## Applying to the owner database (later, with owner approval)

1. Back up first: `docker exec supabase_db_Fishingproject pg_dump -U postgres -Fc postgres > backup-before-register-100.dump`, stored outside Git.
2. Run `npx supabase migration up` against the local stack.
3. Check: `select count(*) from public.species;` returns 100 and `select last_value from public.species_species_id_seq;` returns 100 or more.
4. Optional: `npm run compendium:import -- --dry-run --input <private catalogue dir>` with `COMPENDIUM_DATABASE_URL` set to the local database. It should list 100 rows with distinct ids and report 0 profiles that would change.

## Rollback

Pins may reference the new species through `pin_species`, so check first: `select count(*) from public.pin_species where species_id > 27;`.

- Before any pin uses them, delete ids 28 to 100 (`delete from public.species where species_id > 27;`). Aliases and `private.compendium_taxa` rows cascade. Then `select setval('public.species_species_id_seq', 27);`.
- After pins use them, restore from the `pg_dump` taken before the migration, or set the new species to `draft` (they stop appearing in search and pin selection) instead of deleting them.
