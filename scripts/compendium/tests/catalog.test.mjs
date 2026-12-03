import assert from 'node:assert/strict'
import { test } from 'node:test'
import { spawnSync } from 'node:child_process'
import { readFile, readdir, writeFile, unlink } from 'node:fs/promises'
import { resolve } from 'node:path'
import { installArtwork, sha256 } from '../artwork.mjs'
import { loadCatalog } from '../catalog.mjs'
import { approvedSample, pixels, pilotDrafts, sample, save, workspace } from './fixtures.mjs'

test('shipped pilot identities match their FL6 register sources', async () => {
  const entries = new Map((await loadCatalog(resolve('compendium'))).map(({ data }) => [data.slug, data]))
  for (const [slug, name, key] of [
    ['gadda', 'Esox lucius', '2346633'],
    ['roding', 'Salvelinus alpinus', '4284021'],
    ['torsk', 'Gadus morhua', '8084280']
  ]) {
    assert.equal(entries.get(slug)?.scientificName, name)
    assert.deepEqual(entries.get(slug).taxon, { authority: 'gbif', key })
  }
})
test('pilot drafts expose no publishable assets', async (t) => {
  const root = await workspace(t)
  await pilotDrafts(root)
  const entries = await loadCatalog(root)
  assert.equal(entries.length, 3)
  assert.ok(entries.every((e) => e.data.status === 'draft' && e.assets.length === 0 && !e.fingerprint))
})
test('CLI check works offline and a database comparison requires an explicit connection', async (t) => {
  const root = await workspace(t)
  await pilotDrafts(root)
  for (const [flag, status] of [
    ['--check', 0],
    ['--dry-run', 1]
  ]) {
    const r = spawnSync(process.execPath, ['scripts/compendium/import.mjs', flag, '--input', root], {
      encoding: 'utf8',
      env: { ...process.env, COMPENDIUM_DATABASE_URL: '' }
    })
    assert.equal(r.status, status)
    assert.match(r.stdout + r.stderr, status ? /COMPENDIUM_DATABASE_URL/ : /Validated locally/)
  }
})
test('reviewed assets have stable public paths, decoded dimensions and illustrated baits', async (t) => {
  const root = await workspace(t),
    d = sample()
  await save(root, d)
  const [e] = await loadCatalog(root)
  assert.equal(e.artwork.desktop.width, 4)
  assert.equal(e.artwork.desktop.height, 3)
  assert.equal(e.artwork.desktop.path, 'compendium/images/' + sha256(pixels) + '.webp')
  assert.deepEqual(e.baits[0].illustration, e.artwork.desktop)
  await writeFile(resolve(root, 'artwork/renamed.webp'), pixels)
  d.assets.plate.file = 'renamed.webp'
  await save(root, d)
  assert.equal((await loadCatalog(root))[0].fingerprint, e.fingerprint)
})
const bad = [
  [
    'reviewed status',
    (d) => {
      d.status = 'reviewed'
    },
    /status 'reviewed' is no longer supported; use 'approved' or 'verified'/
  ],
  [
    'verified without a facts review',
    (d) => {
      d.review.facts = null
    },
    /facts review/
  ],
  [
    'verified without a fact-check method',
    (d) => {
      d.review.facts.method = ''
    },
    /method/
  ],
  [
    'verified facts without method field',
    (d) => {
      delete d.review.facts.method
    },
    /method/
  ],
  [
    'approved without publication review',
    (d) => {
      d.status = 'approved'
      delete d.review.publication
    },
    /publication/
  ],
  [
    'verified with null publication review',
    (d) => {
      d.review.publication = null
    },
    /publication/
  ],
  [
    'invalid publication date',
    (d) => {
      d.review.publication.date = '2026-02-31'
    },
    /date/
  ],
  [
    'unknown publication field',
    (d) => {
      d.review.publication.role = 'x'
    },
    /unknown field/
  ],
  [
    'review',
    (d) => {
      d.review.facts = null
    },
    /review/
  ],
  [
    'invalid date',
    (d) => {
      d.review.art.date = '2026-02-31'
    },
    /date/
  ],
  [
    'temporary image',
    (d) => {
      d.assets.plate.status = 'temporary'
    },
    /Temporary/
  ],
  [
    'missing desktop image',
    (d) => {
      d.image.desktop = null
    },
    /desktop/
  ],
  [
    'unknown bait image',
    (d) => {
      d.preferredBaits[0].asset = 'missing'
    },
    /Unknown asset/
  ],
  [
    'missing bait illustration',
    (d) => {
      d.preferredBaits[0].asset = null
    },
    /illustration/
  ],
  [
    'invalid focus',
    (d) => {
      d.image.focus = [0.5, 2]
    },
    /focus/
  ],
  [
    'inverted range',
    (d) => {
      d.facts.sizeWeight.lengthCm = [3, 1]
    },
    /range/
  ],
  [
    'unexplained weight gap',
    (d) => {
      d.facts.sizeWeight.weightGap = null
    },
    /explanation/
  ],
  [
    'gap and value',
    (d) => {
      d.facts.family.gap = 'Gap'
    },
    /value and a gap/
  ],
  [
    'uncovered facts',
    (d) => {
      d.sources[0].fields = ['family']
    },
    /source/
  ],
  [
    'unsafe source scheme',
    (d) => {
      d.sources[0].url = 'file:///article'
    },
    /URL/
  ],
  [
    'Both stored as habitat',
    (d) => {
      d.waterTypes = ['both']
    },
    /waterTypes/
  ],
  [
    'Global stored as continent',
    (d) => {
      d.regions = ['global']
    },
    /regions/
  ],
  [
    'duplicate region',
    (d) => {
      d.regions = ['europe', 'europe']
    },
    /regions/
  ],
  [
    'invalid language',
    (d) => {
      d.aliases.english = []
    },
    /language/
  ],
  [
    'path escape',
    (d) => {
      d.assets.plate.file = '../outside.webp'
    },
    /relative/
  ],
  [
    'wrong digest',
    (d) => {
      d.assets.plate.sha256 = '0'.repeat(64)
    },
    /SHA-256/
  ],
  [
    'unknown manifest field',
    (d) => {
      d.diets = 'Typo'
    },
    /unknown field/
  ]
]
for (const [label, change, expected] of bad)
  test('rejects ' + label, async (t) => {
    const root = await workspace(t),
      d = sample()
    change(d)
    await save(root, d)
    await assert.rejects(loadCatalog(root), expected)
  })
test('approved status publishes without a facts review and keeps every other publication check', async (t) => {
  const root = await workspace(t),
    d = approvedSample()
  await save(root, d)
  const [e] = await loadCatalog(root)
  assert.equal(e.data.status, 'approved')
  assert.match(e.fingerprint, /^[0-9a-f]{64}$/)
  d.facts.family = { text: null, gap: null }
  await save(root, d)
  await assert.rejects(loadCatalog(root), /explanation/)
})
test('drafts need no publication review and keep validating', async (t) => {
  const root = await workspace(t),
    d = sample()
  Object.assign(d, { status: 'draft' })
  d.review = { facts: null, art: null }
  d.assets.plate.status = 'temporary'
  await save(root, d)
  assert.equal((await loadCatalog(root))[0].data.status, 'draft')
})
test('missing artwork and corrupt compressed pixels are rejected even with a matching digest', async (t) => {
  const root = await workspace(t),
    d = sample()
  d.assets.plate.file = 'missing.webp'
  await save(root, d)
  await assert.rejects(loadCatalog(root), /ENOENT/)
  const damaged = Buffer.from(pixels)
  damaged.fill(255, 26)
  d.assets.plate.file = 'test.webp'
  d.assets.plate.sha256 = sha256(damaged)
  await writeFile(resolve(root, 'artwork/test.webp'), damaged)
  await save(root, d)
  await assert.rejects(loadCatalog(root), /Decoding|dimensions|WebP/i)
})
test('duplicate scientific names and external taxon keys reject the batch', async (t) => {
  const root = await workspace(t),
    a = sample('fish-a'),
    b = sample('fish-b')
  await save(root, a)
  b.scientificName = a.scientificName.toLowerCase()
  await save(root, b)
  await assert.rejects(loadCatalog(root), /Duplicate scientific name/)
  b.scientificName = 'Other species'
  b.taxon = a.taxon
  await save(root, b)
  await assert.rejects(loadCatalog(root), /Duplicate taxon/)
})
test('immutable publication writes complete files and refuses corrupted public content', async (t) => {
  const root = await workspace(t),
    d = sample()
  await save(root, d)
  const [e] = await loadCatalog(root),
    out = resolve(root, 'web'),
    file = resolve(out, e.artwork.desktop.path)
  await installArtwork(e.assets, out)
  await installArtwork(e.assets, out)
  assert.deepEqual(await readFile(file), pixels)
  assert.equal((await readdir(resolve(out, 'compendium/images'))).length, 1)
  await writeFile(file, 'broken')
  await assert.rejects(installArtwork(e.assets, out), /wrong SHA/)
  await unlink(file)
  await writeFile(e.assets[0].file, 'changed')
  await assert.rejects(installArtwork(e.assets, out), /changed during import/)
})
