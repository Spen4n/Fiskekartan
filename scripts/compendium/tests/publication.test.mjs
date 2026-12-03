import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { access, readFile, unlink } from 'node:fs/promises'
import { resolve } from 'node:path'
import { openFl5Lab } from '../../../supabase/tests/property/fl5Lab.ts'
import { loadCatalog } from '../catalog.mjs'
import { importCatalog } from '../publication.mjs'
import { approvedSample, pixels, pilotDrafts, sample, save, workspace } from './fixtures.mjs'

const run = promisify(execFile)
const prefix = 'b1-' + randomUUID()
const activeSlugs = new Set()
let sql
before(async () => {
  if (!process.env.FL5_TEST_DB_URL) throw new Error('Use the explicitly marked disposable test stack')
  sql = await openFl5Lab(process.env.FL5_TEST_DB_URL)
})
after(async () => {
  if (!sql) return
  try {
    if (activeSlugs.size)
      await sql.begin(async (tx) => {
        const ids = await tx`select species_id from public.species where slug in ${tx([...activeSlugs])}`
        if (!ids.length) return
        const keys = ids.map((r) => r.species_id)
        await tx`delete from private.compendium_publications where species_id in ${tx(keys)}`
        await tx`delete from public.species where species_id in ${tx(keys)}`
      })
  } finally {
    await sql.end()
  }
})
async function fixture(t, suffix, make = sample) {
  const root = await workspace(t),
    d = make(prefix + '-' + suffix)
  activeSlugs.add(d.slug)
  await save(root, d)
  return { root, d, publicDir: resolve(root, 'out') }
}
async function perform(f, apply = true, db = sql) {
  return importCatalog(db, await loadCatalog(f.root), { apply, publicDir: f.publicDir })
}
async function profile(id) {
  return (await sql`select public.get_compendium_profile(${id}) as detail`)[0].detail
}

test('database dry run resolves three FL6 species without publishing drafts', async (t) => {
  const root = await workspace(t)
  await pilotDrafts(root)
  const rows = await importCatalog(sql, await loadCatalog(root), { apply: false, publicDir: root })
  const ids = await sql`select species_id from public.species where slug in ('roding','gadda','torsk')`
  assert.equal(rows.length, 3)
  assert.deepEqual(new Set(rows.map((r) => r.speciesId)), new Set(ids.map((r) => r.species_id)))
  assert.ok(rows.every((r) => r.action === 'draft'))
  await assert.rejects(access(resolve(root, 'compendium')), { code: 'ENOENT' })
})
test('first publication cannot claim the known taxon key of an unpublished FL6 register species', async (t) => {
  const f = await fixture(t, 'first-conflict')
  f.d.taxon = { authority: 'gbif', key: '4284021' }
  await save(f.root, f.d)
  await assert.rejects(perform(f, false), /identity/)
  await assert.rejects(perform(f), /identity/)
  assert.equal((await sql`select 1 from public.species where slug=${f.d.slug}`).length, 0)
})
test('CLI dry run, publish, English fallback, unchanged import and missing image repair', async (t) => {
  const f = await fixture(t, 'cli')
  const call = async (flag) =>
    (
      await run(
        process.execPath,
        ['scripts/compendium/import.mjs', flag, '--input', f.root, '--public-dir', f.publicDir],
        { env: { ...process.env, COMPENDIUM_DATABASE_URL: process.env.FL5_TEST_DB_URL } }
      )
    ).stdout
  assert.match(await call('--dry-run'), /would change: 1/)
  await assert.rejects(access(f.publicDir), { code: 'ENOENT' })
  assert.equal((await sql`select 1 from public.species where slug=${f.d.slug}`).length, 0)
  assert.match(await call('--apply'), /Committed profiles: 1/)
  const [row] =
    await sql`select s.species_id,p.xmin::text as generation from public.species s join private.compendium_publications p using(species_id) where s.slug=${f.d.slug}`
  const data = await profile(row.species_id)
  assert.deepEqual(data.names, f.d.names)
  assert.equal(data.artwork.desktop.width, 4)
  assert.equal(data.preferredBaits[0].illustration.path, data.artwork.desktop.path)
  const target = resolve(f.publicDir, data.artwork.desktop.path)
  await unlink(target)
  assert.match(await call('--apply'), /Committed profiles: 0/)
  assert.deepEqual(await readFile(target), pixels)
  const [same] =
    await sql`select xmin::text as generation from private.compendium_publications where species_id=${row.species_id}`
  assert.equal(same.generation, row.generation)
})
test('an incomplete or invalid revision preserves the public release', async (t) => {
  const f = await fixture(t, 'draft')
  const [{ speciesId: id }] = await perform(f)
  Object.assign(f.d, { status: 'draft', revision: 2, description: 'Unpublished' })
  f.d.review.facts = null
  await save(f.root, f.d)
  assert.equal((await perform(f))[0].action, 'draft')
  assert.equal((await profile(id)).description, 'Synthetic description')
  f.d.status = 'verified'
  await save(f.root, f.d)
  await assert.rejects(perform(f), /review/)
  assert.equal((await profile(id)).revision, 1)
})
test('conflicting scientific names or external taxon keys do not merge published species', async (t) => {
  const a = await fixture(t, 'identity'),
    b = await fixture(t, 'conflict')
  await perform(a)
  const name = b.d.scientificName
  b.d.scientificName = a.d.scientificName.toLowerCase()
  await save(b.root, b.d)
  await assert.rejects(perform(b), /identity/)
  b.d.scientificName = name
  b.d.taxon = a.d.taxon
  await save(b.root, b.d)
  await assert.rejects(perform(b), /identity/)
  assert.equal((await sql`select 1 from public.species where slug=${b.d.slug}`).length, 0)
})
test('failure after writing the entire transaction rolls back all species and permits retry', async (t) => {
  const f = await fixture(t, 'atomic-a'),
    b = sample(prefix + '-atomic-b')
  activeSlugs.add(b.slug)
  await save(f.root, b)
  const failCommit = {
    begin: (options, fn) =>
      sql.begin(options, async (tx) => {
        await fn(tx)
        await tx`select 1/0`
      })
  }
  await assert.rejects(perform(f, true, failCommit), (error) => error.code === '22012')
  assert.equal((await sql`select 1 from public.species where slug in (${f.d.slug},${b.slug})`).length, 0)
  assert.equal((await perform(f)).filter((row) => row.action === 'new').length, 2)
})
test('racing revisions serialize, preserve one winning version and reject a stale retry', async (t) => {
  const a = await fixture(t, 'race'),
    b = await fixture(t, 'other-workspace')
  const obsolete = resolve(b.root, 'species', b.d.slug + '.json')
  await unlink(obsolete)
  b.d = structuredClone(a.d)
  b.d.description = 'Other release'
  await save(b.root, b.d)
  const res = await Promise.allSettled([perform(a), perform(b)])
  assert.equal(res.filter((r) => r.status === 'fulfilled').length, 1)
  assert.match(res.find((r) => r.status === 'rejected').reason.message, /revision/)
  const f = res[0].status === 'fulfilled' ? a : b
  const [{ speciesId: id }] = await perform(f)
  assert.equal((await profile(id)).description, f.d.description)
  f.d.revision = 2
  await save(f.root, f.d)
  await perform(f)
  f.d.revision = 1
  await save(f.root, f.d)
  await assert.rejects(perform(f), /revision/)
})
test('publication preserves real FL6 pin and private favourite-copy species links', async (t) => {
  const f = await fixture(t, 'pins')
  const staged = await loadCatalog(f.root),
    rewind = new Error('discard isolated pin fixtures')
  await assert.rejects(
    sql.begin(async (tx) => {
      const [{ species_id: id }] =
        await tx`insert into public.species(slug,scientific_name,name_en,name_sv,status)
      values(${f.d.slug},${f.d.scientificName},'Old name','Ursprungligt namn','approved') returning species_id`
      const [{ owner, fan }] =
        await tx`select tests.create_user(gen_random_uuid()::text||'@example.test') as owner,tests.create_user(gen_random_uuid()::text||'@example.test') as fan`
      await tx`select tests.authenticate_as(${owner})`
      const [{ pin }] =
        await tx`select public.create_pin('B1 fixture',42,-30,'no',null,null,'public',array[${id}::integer]) as pin`
      await tx`reset role`
      await tx`select tests.authenticate_as(${fan})`
      const [{ copy }] = await tx`select public.favorite_pin(${pin}) as copy`
      await tx`reset role`
      const links = async () =>
        Array.from(
          await tx`select pin_id,species_id,sort_order from public.pin_species where pin_id in (${pin},${copy}) order by pin_id`
        )
      const before = await links()
      assert.equal(before.length, 2)
      const nested = { begin: (_options, fn) => tx.savepoint(fn) }
      const [r] = await importCatalog(nested, staged, { apply: true, publicDir: f.publicDir })
      assert.equal(r.speciesId, id)
      assert.deepEqual(await links(), before)
      assert.equal(
        (await tx`select public.get_compendium_profile(${id}) as data`)[0].data.names.sv,
        'Ursprungligt namn'
      )
      throw rewind
    }),
    (e) => e === rewind
  )
})
test('a later release replaces classifications and preferred names while preserving searchable aliases', async (t) => {
  const f = await fixture(t, 'reclass')
  const [{ speciesId: id }] = await perform(f)
  Object.assign(f.d, {
    revision: 2,
    names: { en: 'New name', sv: 'Granskat namn' },
    regions: ['antarctica'],
    waterTypes: ['saltwater'],
    preferredBaits: []
  })
  await save(f.root, f.d)
  assert.equal((await perform(f))[0].speciesId, id)
  const current = await profile(id)
  assert.deepEqual(current.names, f.d.names)
  assert.deepEqual(current.regions, ['antarctica'])
  assert.deepEqual(current.water_types, ['saltwater'])
  assert.deepEqual(current.preferredBaits, [])
  assert.ok(current.aliases.some((a) => a.name === 'Test ' + f.d.slug))
})
test('an existing registry draft cannot be silently promoted', async (t) => {
  const f = await fixture(t, 'held')
  const [r] = await sql`insert into public.species(slug,scientific_name,name_en,name_sv,status)
    values(${f.d.slug},${f.d.scientificName},'Held','Held','draft') returning species_id`
  await assert.rejects(perform(f), /not approved/)
  assert.equal(await profile(r.species_id), null)
})

test('a draft is never published, even with a complete review block', async (t) => {
  const f = await fixture(t, 'never-draft')
  Object.assign(f.d, { status: 'draft' })
  f.d.assets.plate.status = 'temporary'
  await save(f.root, f.d)
  const [r] = await perform(f)
  assert.equal(r.action, 'draft')
  assert.equal((await sql`select 1 from public.species where slug=${f.d.slug}`).length, 0)
})
test('approved publishes without a facts review and verified exposes its date but never a reviewer', async (t) => {
  const a = await fixture(t, 'approved', approvedSample),
    v = await fixture(t, 'verified')
  const [{ speciesId: ida }] = await perform(a)
  const [{ speciesId: idv }] = await perform(v)
  const pa = await profile(ida),
    pv = await profile(idv)
  assert.equal(pa.readiness, 'approved')
  assert.equal(pa.factsReviewedOn, null)
  assert.equal(pa.artReviewedOn, '2026-11-30')
  assert.equal(pv.readiness, 'verified')
  assert.equal(pv.factsReviewedOn, '2026-11-30')
  const [row] = await sql`select fact_review_method,published_on::text as published_on from private.compendium_publications where species_id=${idv}`
  assert.equal(row.fact_review_method, 'Compared with synthetic sources')
  assert.equal(row.published_on, '2026-12-01')
  assert.doesNotMatch(JSON.stringify([pa, pv]), /Private|reviewer|publisher/)
})
test('approved to verified needs a revision bump, updates in place and keeps the profile readable', async (t) => {
  const f = await fixture(t, 'upgrade', approvedSample)
  const [{ speciesId: id }] = await perform(f)
  const [before] = await sql`select xmin::text as generation from private.compendium_publications where species_id=${id}`
  Object.assign(f.d, { status: 'verified' })
  f.d.review.facts = sample().review.facts
  await save(f.root, f.d)
  await assert.rejects(perform(f), /revision/)
  assert.equal((await profile(id)).readiness, 'approved')
  f.d.revision = 2
  await save(f.root, f.d)
  assert.equal((await perform(f))[0].action, 'update')
  const after = await profile(id)
  assert.equal(after.readiness, 'verified')
  assert.equal(after.factsReviewedOn, '2026-11-30')
  assert.equal(after.revision, 2)
  assert.equal((await sql`select 1 from public.species where slug=${f.d.slug}`).length, 1)
  assert.notEqual(
    (await sql`select xmin::text as generation from private.compendium_publications where species_id=${id}`)[0].generation,
    before.generation
  )
})
test('verified to approved with a revision bump clears the fact-check data', async (t) => {
  const f = await fixture(t, 'downgrade')
  const [{ speciesId: id }] = await perform(f)
  Object.assign(f.d, { status: 'approved', revision: 2 })
  f.d.review.facts = null
  await save(f.root, f.d)
  await perform(f)
  const current = await profile(id)
  assert.equal(current.readiness, 'approved')
  assert.equal(current.factsReviewedOn, null)
  const [row] = await sql`select fact_review_method from private.compendium_publications where species_id=${id}`
  assert.equal(row.fact_review_method, null)
})