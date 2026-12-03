import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { sha256 } from '../artwork.mjs'
import { CREDIT, RIGHTS, preparePublicationCopy } from '../prepare-publication-copy.mjs'
import { pixels, sample, workspace } from './fixtures.mjs'

async function privateCatalogue(t) {
  const root = await workspace(t)
  const data = sample('prep-fixture')
  data.status = 'draft'
  data.review = { facts: null, art: { by: 'Owner', date: '2026-12-01' } }
  data.preferredBaits = []
  data.image = { desktop: 'plate', mobile: 'plate-m', focus: [0.5, 0.3] }
  data.assets['plate-m'] = { ...data.assets.plate, alt: 'Mobile', credit: 'Old', rights: 'Old' }
  data.assets.plate = { ...data.assets.plate, credit: 'Old', rights: 'Old' }
  await writeFile(resolve(root, 'species/prep-fixture.json'), JSON.stringify(data, null, 2))
  const hash = sha256(pixels)
  await writeFile(
    resolve(root, 'delivery-lock.json'),
    JSON.stringify([{ slug: 'prep-fixture', desktopSha256: hash, mobileSha256: hash }])
  )
  const out = await mkdtemp(resolve(tmpdir(), 'compendium-copy-'))
  t.after(() => rm(out, { recursive: true, force: true }))
  return { root, out: resolve(out, 'copy'), data }
}

test('prepares an approved copy without touching facts or texts', async (t) => {
  const { root, out, data } = await privateCatalogue(t)
  const manifest = await preparePublicationCopy({ input: root, output: out })
  const copy = JSON.parse(await readFile(resolve(out, 'species/prep-fixture.json'), 'utf8'))
  assert.equal(copy.status, 'approved')
  assert.equal(copy.review.facts, null)
  assert.deepEqual(copy.review.art, data.review.art)
  assert.deepEqual(copy.review.publication, { by: 'Fiskekartan project owner', date: '2026-12-03' })
  for (const a of Object.values(copy.assets)) {
    assert.equal(a.credit, CREDIT)
    assert.equal(a.rights, RIGHTS)
    assert.equal(a.status, 'reviewed')
  }
  assert.equal(copy.description, data.description)
  assert.deepEqual(copy.facts, data.facts)
  assert.deepEqual(copy.sources, data.sources)
  assert.equal(copy.revision, data.revision)
  assert.equal(sha256(await readFile(resolve(out, 'artwork/test.webp'))), sha256(pixels))
  assert.deepEqual(manifest.counts, { species: 1, images: 2 })
})

test('rejects artwork whose bytes do not match the lock', async (t) => {
  const { root, out } = await privateCatalogue(t)
  await writeFile(resolve(root, 'delivery-lock.json'), JSON.stringify([{ slug: 'prep-fixture', desktopSha256: '0'.repeat(64), mobileSha256: '0'.repeat(64) }]))
  await assert.rejects(preparePublicationCopy({ input: root, output: out }), /delivery-lock/)
})

test('refuses output inside the repository, equal to input, or existing without force', async (t) => {
  const { root, out } = await privateCatalogue(t)
  await assert.rejects(preparePublicationCopy({ input: root, output: resolve('tmp-copy') }), /outside the repository/)
  await assert.rejects(preparePublicationCopy({ input: root, output: root }), /overlap/)
  await mkdir(out, { recursive: true })
  await writeFile(resolve(out, 'x.txt'), 'x')
  await assert.rejects(preparePublicationCopy({ input: root, output: out }), /--force/)
  await preparePublicationCopy({ input: root, output: out, force: true })
})
