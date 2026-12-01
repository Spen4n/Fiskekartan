// Generates supabase/migrations/20261201090000_species_register_100.sql (Compendium B2 register).
//
// Reads ONLY identity fields from the private catalogue: slug, scientificName, taxon.authority,
// taxon.key, names.sv and names.en. No profile text, facts, sources or artwork is read or written.
// The catalogue location is never written to the output. Provide it with --catalogue <dir> or
// the FISKEKARTAN_PRIVATE_CATALOGUE environment variable. <dir> holds the species/*.json files
// (or is that species directory itself).
//
//   node scripts/compendium/generate-register-migration.mjs --catalogue <dir> [--check]
//
// --check validates and prints a summary without writing the migration.
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const migrations = join(root, 'supabase', 'migrations')
const SEED_FILE = '20261119005326_species_seed.sql'
const TAXA_FILE = '20261130030000_compendium_publications.sql'
export const OUTPUT_FILE = '20261201090000_species_register_100.sql'
const EXPECTED_EXISTING = 27
const EXPECTED_TOTAL = 100
const FIRST_NEW_ID = EXPECTED_EXISTING + 1

const fail = (message) => {
  throw new Error(message)
}

/** The 27 existing entries, in seed order (ids 1 to 27 come from the identity column). */
export async function readExisting() {
  const seed = await readFile(join(migrations, SEED_FILE), 'utf8')
  const taxa = await readFile(join(migrations, TAXA_FILE), 'utf8')
  const rows = [
    ...seed
      .split('insert into public.species_aliases')[0]
      .matchAll(/^\s*\('([a-z0-9-]+)', '([^']+)', '([^']+)', '([^']+)', 'approved'\)/gm)
  ].map((m, i) => ({ id: i + 1, slug: m[1], scientificName: m[2], nameSv: m[3], nameEn: m[4] }))
  const keys = new Map(
    [...taxa.matchAll(/^\s*\('([a-z0-9-]+)', '([^']+)', '(\d+)'\)/gm)].map((m) => [m[1], { sci: m[2], key: m[3] }])
  )
  if (rows.length !== EXPECTED_EXISTING) fail('Expected ' + EXPECTED_EXISTING + ' seed species, found ' + rows.length)
  for (const r of rows) {
    const t = keys.get(r.slug)
    if (!t || t.sci !== r.scientificName) fail('No matching B1 taxon key for existing species ' + r.slug)
    r.authority = 'gbif'
    r.taxonKey = t.key
  }
  if (keys.size !== EXPECTED_EXISTING) fail('B1 migration lists ' + keys.size + ' taxon keys')
  return rows
}

/** Identity fields only. */
export async function readPrivate(dir) {
  const base = existsSync(join(dir, 'species')) ? join(dir, 'species') : dir
  const files = (await readdir(base)).filter((f) => f.endsWith('.json')).sort()
  const out = []
  for (const f of files) {
    const j = JSON.parse(await readFile(join(base, f), 'utf8'))
    const e = {
      slug: j.slug,
      scientificName: j.scientificName,
      authority: j.taxon?.authority,
      taxonKey: String(j.taxon?.key ?? ''),
      nameSv: j.names?.sv,
      nameEn: j.names?.en
    }
    for (const [k, v] of Object.entries(e)) {
      if (typeof v !== 'string' || v.trim() === '' || v !== v.trim()) fail(f + ': invalid ' + k)
    }
    if (!/^[a-z0-9-]+$/.test(e.slug)) fail(f + ': invalid slug ' + e.slug)
    if (e.authority !== 'gbif' || !/^\d+$/.test(e.taxonKey)) fail(f + ': taxon must be a numeric gbif key')
    out.push(e)
  }
  return out
}

const dupes = (items, pick, label) => {
  const seen = new Map()
  for (const i of items) {
    const k = pick(i)
    if (seen.has(k)) fail('Duplicate ' + label + ': ' + k)
    seen.set(k, i)
  }
}

/** Splits the catalogue into recognised existing species and new ones, with identity checks. */
export function plan(existing, entries) {
  dupes(entries, (e) => e.slug, 'slug')
  dupes(entries, (e) => e.scientificName.toLowerCase(), 'scientific name')
  dupes(entries, (e) => e.taxonKey, 'GBIF key')
  const bySlug = new Map(existing.map((e) => [e.slug, e]))
  const bySci = new Map(existing.map((e) => [e.scientificName, e]))
  const byKey = new Map(existing.map((e) => [e.taxonKey, e]))
  const recognised = new Set()
  const fresh = []
  const nameNotes = []
  for (const e of entries) {
    const hits = new Set([bySlug.get(e.slug), bySci.get(e.scientificName), byKey.get(e.taxonKey)].filter(Boolean))
    if (hits.size === 0) {
      fresh.push(e)
      continue
    }
    const [hit] = hits
    if (hits.size > 1 || hit.slug !== e.slug || hit.scientificName !== e.scientificName || hit.taxonKey !== e.taxonKey) {
      fail('Identity conflict: ' + e.slug + ' partly matches existing species ' + [...hits].map((h) => h.slug).join(','))
    }
    recognised.add(hit.id)
    if (hit.nameSv !== e.nameSv || hit.nameEn !== e.nameEn) nameNotes.push(hit.slug)
  }
  if (recognised.size !== EXPECTED_EXISTING) {
    fail('Recognised ' + recognised.size + ' of ' + EXPECTED_EXISTING + ' existing species in the catalogue')
  }
  // Fixed order: scientific name, binary (code unit) comparison, then ids 28 and up.
  fresh.sort((a, b) => (a.scientificName < b.scientificName ? -1 : a.scientificName > b.scientificName ? 1 : 0))
  fresh.forEach((e, i) => (e.id = FIRST_NEW_ID + i))
  if (EXPECTED_EXISTING + fresh.length !== EXPECTED_TOTAL) {
    fail('Expected ' + EXPECTED_TOTAL + ' species in total, got ' + (EXPECTED_EXISTING + fresh.length))
  }
  return { fresh, nameNotes }
}

const q = (s) => "'" + s.replaceAll("'", "''") + "'"

export function render(fresh) {
  const values = fresh
    .map((e) => '  (' + [e.id, q(e.slug), q(e.scientificName), q(e.nameSv), q(e.nameEn), q(e.authority), q(e.taxonKey)].join(', ') + ')')
    .join(',\n')
  const last = FIRST_NEW_ID + fresh.length - 1
  return `-- Compendium B2: species register 100. Generated by scripts/compendium/generate-register-migration.mjs.
-- Registers ${fresh.length} further species with permanent ids ${FIRST_NEW_ID} to ${last}, ordered by scientific name
-- (binary comparison). Ids 1 to ${EXPECTED_EXISTING} are unchanged. This is a register, not a publication: no row is
-- written to private.compendium_publications and every profile stays a draft.
-- Contents: slug, scientific name, Swedish name, English name and GBIF taxon key only.
-- The Swedish and English names are the only aliases, as for the existing species (is_preferred false).
-- The migration stops with an exception if an id, slug, scientific name or taxon key already
-- exists with different data. Rows that are already present with identical data are skipped.
do $register$
declare
  r record;
  existing public.species%rowtype;
  n_new integer := 0;
  n_skipped integer := 0;
  seq text;
begin
  for r in
    select * from (values
${values}
    ) as t(species_id, slug, scientific_name, name_sv, name_en, authority, taxon_key)
    order by species_id
  loop
    select * into existing from public.species s
      where s.species_id = r.species_id or s.slug = r.slug or s.scientific_name = r.scientific_name
      limit 1;
    if found then
      if existing.species_id = r.species_id and existing.slug = r.slug
         and existing.scientific_name = r.scientific_name and existing.name_sv = r.name_sv
         and existing.name_en = r.name_en and existing.status = 'approved'
         and exists (select 1 from private.compendium_taxa t
                     where t.species_id = r.species_id and t.authority = r.authority and t.taxon_key = r.taxon_key)
         and (select count(*) from public.species s
              where s.species_id = r.species_id or s.slug = r.slug or s.scientific_name = r.scientific_name) = 1 then
        n_skipped := n_skipped + 1;
        continue;
      end if;
      raise exception 'species register conflict for id % (%): an id, slug or scientific name exists with different data',
        r.species_id, r.slug;
    end if;
    if exists (select 1 from private.compendium_taxa t
               where (t.authority = r.authority and t.taxon_key = r.taxon_key) or t.species_id = r.species_id) then
      raise exception 'species register conflict for id % (%): the taxon key or id is already registered', r.species_id, r.slug;
    end if;

    insert into public.species (species_id, slug, scientific_name, name_sv, name_en, status)
      overriding system value
      values (r.species_id, r.slug, r.scientific_name, r.name_sv, r.name_en, 'approved');
    insert into public.species_aliases (species_id, lang, alias)
      values (r.species_id, 'sv', r.name_sv), (r.species_id, 'en', r.name_en);
    insert into private.compendium_taxa (species_id, authority, taxon_key)
      values (r.species_id, r.authority, r.taxon_key);
    n_new := n_new + 1;
  end loop;

  if n_new + n_skipped <> ${fresh.length} then
    raise exception 'species register: expected ${fresh.length} rows, processed %', n_new + n_skipped;
  end if;
  if (select count(*) from public.species where status = 'approved') <> ${EXPECTED_TOTAL} then
    raise exception 'species register: expected exactly ${EXPECTED_TOTAL} approved species';
  end if;

  -- Next generated id is ${last + 1}. The sequence is never moved backwards.
  seq := pg_get_serial_sequence('public.species', 'species_id');
  if coalesce((select s.last_value from pg_sequences s
               where s.schemaname || '.' || s.sequencename = replace(seq, '"', '')), 0) < ${last} then
    perform setval(seq, ${last});
  end if;
end
$register$;
`
}

async function main() {
  const { values } = parseArgs({ options: { catalogue: { type: 'string' }, check: { type: 'boolean' } } })
  const dir = values.catalogue ?? process.env.FISKEKARTAN_PRIVATE_CATALOGUE
  if (!dir) fail('Provide --catalogue <dir> or FISKEKARTAN_PRIVATE_CATALOGUE.')
  const { fresh, nameNotes } = plan(await readExisting(), await readPrivate(resolve(dir)))
  console.log('Existing species recognised and skipped: ' + EXPECTED_EXISTING)
  console.log('New species: ' + fresh.length + ' (ids ' + fresh[0].id + ' to ' + fresh.at(-1).id + ', ordered by scientific name)')
  if (nameNotes.length) console.log('Catalogue names differ from the registered names (registered names kept): ' + nameNotes.join(', '))
  if (values.check) return
  const out = join(migrations, OUTPUT_FILE)
  await writeFile(out, render(fresh), { encoding: 'utf8' })
  console.log('Wrote supabase/migrations/' + OUTPUT_FILE)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e.message)
    process.exitCode = 1
  })
}
