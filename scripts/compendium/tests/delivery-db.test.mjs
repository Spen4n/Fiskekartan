import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { openFl5Lab } from '../../../supabase/tests/property/fl5Lab.ts'
import { loadCatalog } from '../catalog.mjs'
import { importCatalog } from '../publication.mjs'

test('B1 resolves the 27 register IDs and keeps all 100 drafts outside both public read roles', async (t) => {
  assert.ok(process.env.COMPENDIUM_REVIEW_INPUT && process.env.FL5_TEST_DB_URL,
    'Point at the private delivery and the explicitly marked disposable FL5 test database.')
  const sql = await openFl5Lab(process.env.FL5_TEST_DB_URL)
  t.after(() => sql.end())
  const input = resolve(process.env.COMPENDIUM_REVIEW_INPUT)
  const entries = await loadCatalog(input)
  assert.equal(entries.length, 100)
  const slugs = entries.map(e => e.data.slug)
  const before = await sql`select species_id, slug from public.species where slug in ${sql(slugs)} order by species_id`
  assert.equal(before.length, 27, 'Run on the pre-publication B2 seed in the disposable lab.')
  const keys = before.map(r => r.species_id)
  const pinLinks = () => sql`select pin_id, species_id, sort_order from public.pin_species
    where species_id in ${sql(keys)} order by pin_id, sort_order`
  const linksBefore = await pinLinks()
  const plan = await importCatalog(sql, entries, { apply: false, publicDir: input })
  assert.deepEqual(new Set(plan.filter(r => r.speciesId).map(r => r.speciesId)), new Set(before.map(r => r.species_id)))
  assert.equal(plan.filter(r => r.speciesId === null && r.slug.startsWith('eu-')).length, 73)
  assert.ok(plan.every(r => r.action === 'draft'))
  const [{ oid }] = await sql`select 'private.compendium_publications'::regclass::oid as oid`
  for (const role of ['anon', 'authenticated']) {
    await sql.begin('read only', async (tx) => {
      if (role === 'anon') await tx`set local role anon`
      else await tx`set local role authenticated`
      const ids = entries.map(e => before.find(r => r.slug === e.data.slug)?.species_id ?? -Number(e.data.taxon.key))
      const [row] = await tx`select count(*)::int as disclosed from unnest(${ids}::integer[]) as x(id)
        where public.get_compendium_profile(x.id) is not null`
      assert.equal(row.disclosed, 0)
      const listed = await tx`select slug from public.list_compendium_species(0,200) where slug in ${tx(slugs)}`
      assert.equal(listed.length, 0)
      // The pin picker uses search_species, even when the main menu reviews local drafts.
      const picker = await tx`select s.slug, m.species_id from public.species s
        cross join lateral public.search_species(s.scientific_name) m
        where s.slug in ${tx(slugs)} and s.slug=m.slug order by s.species_id`
      assert.deepEqual(picker.map(r => [r.slug, r.species_id]), before.map(r => [r.slug, r.species_id]))
      const [p] = await tx`select has_table_privilege(current_user, ${oid}::oid, 'select') as can_read`
      assert.equal(p.can_read, false)
    })
  }
  const after = await sql`select species_id, slug from public.species where slug in ${sql(slugs)} order by species_id`
  assert.deepEqual([...before], [...after])
  assert.deepEqual([...(await pinLinks())], [...linksBefore])
})
