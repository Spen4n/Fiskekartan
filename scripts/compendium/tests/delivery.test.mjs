import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { sha256 } from '../artwork.mjs'
import { loadCatalog } from '../catalog.mjs'
import { reviewIdentity, readSeedRegister } from '../review-registry.mjs'
import { sample, save, workspace } from './fixtures.mjs'

const seed = await readSeedRegister(process.cwd())
const pilots = new Set(['gadda','roding','torsk'])
async function json(path) {
  return JSON.parse(await readFile(path, 'utf8'))
}

test('existing identities require the same slug, scientific name and external key', () => {
  const pike = { slug: 'gadda', scientificName: 'Esox lucius', taxon: { authority: 'gbif', key: '2346633' } }
  assert.equal(reviewIdentity(pike, seed).id, 2)
  assert.throws(() => reviewIdentity({ ...pike, scientificName: 'Other fish' }, seed), /identity/)
  assert.throws(() => reviewIdentity({ ...pike, slug: 'another-pike' }, seed), /duplicates/)
  assert.throws(() => reviewIdentity({ ...pike, taxon: {authority: 'gbif', key: '1'} }, seed), /identity/)
  const candidate = {slug: 'new-species', scientificName: 'New species', taxon: {authority:'gbif', key:'9000001'}}
  assert.equal(reviewIdentity(candidate, seed).id, -9000001)
  for (const key of ['0', '-1', '3.2', '01', '9007199254740992'])
    assert.throws(() => reviewIdentity({...candidate, taxon:{authority:'gbif', key}}, seed), /identity/)
})

test('framing rejects inverted bounds and an out-of-band focus', async (t) => {
  const input = await workspace(t)
  const d = sample()
  for (const band of [[0.8,0.2],[-0.1,0.6],[0.65,0.9],[0,1.1]]) {
    d.image.subjectBand = band
    await save(input,d)
    await assert.rejects(loadCatalog(input), /subjectBand|focus/i)
  }
  d.image.subjectBand = [0.1,0.5]
  await save(input,d)
  const [entry] = await loadCatalog(input)
  assert.deepEqual(entry.artwork.subjectBand, [0.1,0.5])
})

test('100 checked profiles, 27 seed identities and 200 distinct verified web files', async () => {
  assert.ok(process.env.COMPENDIUM_REVIEW_INPUT, 'Set COMPENDIUM_REVIEW_INPUT to the prepared private 100-species directory.')
  const dir = resolve(process.env.COMPENDIUM_REVIEW_INPUT)
  const lock = await json(join(dir, 'delivery-lock.json'))
  const entries = await loadCatalog(dir, {previewDrafts: true})
  const ordinary = await loadCatalog(dir)
  assert.equal(entries.length, 100)
  assert.equal(lock.length, 100)
  assert.ok(ordinary.every(e => e.data.status === 'draft' && !e.fingerprint && !e.assets.length))
  const bySlug = new Map(lock.map(r => [r.slug,r]))
  const ids = new Map()
  const photos = new Set()
  const requiredFiles = []
  for (const e of entries) {
    const d = e.data
    const row = bySlug.get(d.slug)
    assert.equal(row.scientificName, d.scientificName)
    assert.equal(d.review.facts, null)
    assert.ok(d.review.art && d.names.sv && d.names.en && d.sources.length && d.regions.length && d.waterTypes.length)
    assert.ok(d.description && d.distributionHabitat && d.facts.diet.text && d.facts.family.text && d.facts.habitat.text)
    const size = d.facts.sizeWeight
    assert.ok(size.lengthCm || size.lengthGap)
    assert.ok(size.weightKg || size.weightGap)
    assert.equal(sha256(await readFile(join(dir,'species', d.slug + '.json'))), row.profileSha256)
    ids.set(d.slug, reviewIdentity(d, seed).id)
    assert.equal(seed.has(d.slug), !d.slug.startsWith('eu-'))
    if (pilots.has(d.slug)) assert.equal(row.masterSha256, row.desktopSha256)
    else assert.equal(e.preview.artwork.subjectBand.length, 2)
    for (const variant of ['desktop','mobile']) {
      const resource = d.assets[d.image[variant]]
      const plate = e.preview.artwork[variant]
      assert.equal(resource.file, d.slug + '_' + variant + '.webp')
      const bytes = await readFile(join(dir, 'artwork', resource.file))
      assert.equal(sha256(bytes), row[variant + 'Sha256'])
      assert.equal(resource.sha256, row[variant + 'Sha256'])
      assert.ok(resource.alt && resource.rights && resource.credit && plate.height > 0 && plate.width > 0)
      assert.ok(plate.path.endsWith('/' + resource.sha256 + '.webp'))
      photos.add(resource.sha256)
      requiredFiles.push(resource.file)
    }
  }
  assert.deepEqual((await readdir(join(dir,'artwork'))).sort(), requiredFiles.sort())
  assert.equal(new Set(lock.map(r => r.scientificName)).size, 100)
  assert.equal(new Set(lock.map(r => r.masterSha256)).size, 100)
  assert.equal(photos.size, 200)
  assert.equal(new Set(ids.values()).size, 100)
  assert.equal([...ids.values()].filter(id => id > 0).length, 27)
  for (const e of entries.slice().reverse())
    assert.equal(reviewIdentity(e.data, seed).id, ids.get(e.data.slug))
})
