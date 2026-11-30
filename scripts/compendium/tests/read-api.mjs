import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { loadCatalog } from '../catalog.mjs'
import { importCatalog } from '../publication.mjs'
import { sample, save, workspace } from './fixtures.mjs'

export async function checkPublicReaders(sql, clients) {
  const slug = 'b1-http-' + randomUUID(),
    cleanups = []
  const root = await workspace({ after: (fn) => cleanups.push(fn) })
  const d = sample(slug)
  try {
    await save(root, d)
    const [{ speciesId: published }] = await importCatalog(sql, await loadCatalog(root), {
      apply: true,
      publicDir: resolve(root, 'web')
    })
    const [hidden] = await sql`insert into public.species(slug,scientific_name,name_en,name_sv,status)
      values(${slug + '-held'},${d.scientificName + ' hidden'},'Hidden','Hidden','draft') returning species_id`
    for (const api of clients) {
      const index = await api.rpc('list_compendium_species', { p_after: published - 1, p_limit: 2 })
      assert.equal(index.error, null)
      assert.ok(index.data.some((s) => s.species_id === published))
      assert.ok(!index.data.some((s) => s.species_id === hidden.species_id))
      const detail = await api.rpc('get_compendium_profile', { p_species_id: published })
      assert.equal(detail.error, null)
      assert.equal(detail.data.names.en, d.names.en)
      assert.ok(!JSON.stringify(detail.data).includes('Private art reviewer'))
      const missing = await api.rpc('get_compendium_profile', { p_species_id: hidden.species_id })
      assert.equal(missing.error, null)
      assert.equal(missing.data, null)
      const direct = await api.schema('private').from('compendium_publications').select('species_id')
      assert.ok(direct.error && direct.data === null)
      const write = await api.from('species').update({ name_en: 'Forbidden' }).eq('species_id', published)
      assert.ok(write.error)
    }
    assert.equal(
      (await sql`select name_en from public.species where species_id=${published}`)[0].name_en,
      d.names.en
    )
  } finally {
    try {
      await sql.begin(async (tx) => {
        await tx`delete from private.compendium_publications p using public.species s where s.species_id=p.species_id and s.slug=${slug}`
        await tx`delete from public.species where slug in (${slug},${slug + '-held'})`
      })
    } finally {
      for (const fn of cleanups) await fn()
    }
  }
}
