import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { sha256 } from '../artwork.mjs'

// Synthetic 4 × 3 pixel WebP and editorial data, generated only inside a test directory.
export const pixels = Buffer.from('UklGRh4AAABXRUJQVlA4TBEAAAAvA4AAAAfQnULUpP+BiOh/AAA=', 'base64')
export async function workspace(t) {
  const root = await mkdtemp(resolve(tmpdir(), 'compendium-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(resolve(root, 'species'))
  await mkdir(resolve(root, 'artwork'))
  await writeFile(resolve(root, 'artwork/test.webp'), pixels)
  return root
}
export function sample(slug = 'b1-fixture') {
  return {
    schemaVersion: 1,
    status: 'verified',
    revision: 1,
    slug,
    scientificName: 'Test species ' + slug,
    taxon: { authority: 'fixture', key: slug },
    names: { en: 'Synthetic ' + slug, de: 'Test ' + slug },
    aliases: { en: ['Fixture alias'] },
    regions: ['europe', 'asia'],
    waterTypes: ['freshwater', 'saltwater'],
    facts: {
      sizeWeight: {
        lengthCm: [2, 3],
        lengthGap: null,
        weightKg: null,
        weightGap: 'Weight not documented in fixture',
        exceptional: 'Separate synthetic maximum'
      },
      family: { text: 'Test family', gap: null },
      diet: { text: 'Test diet', gap: null },
      habitat: { text: 'Test habitat', gap: null }
    },
    description: 'Synthetic description',
    distributionHabitat: 'Synthetic distribution',
    preferredBaits: [{ category: 'Test bait', description: 'Fixture only', asset: 'plate' }],
    sources: [
      {
        title: 'Synthetic source',
        url: 'https://example.test/editorial',
        accessedOn: '2026-11-30',
        fields: [
          'identity',
          'classification',
          'sizeWeight',
          'family',
          'diet',
          'habitat',
          'description',
          'distributionHabitat',
          'preferredBaits'
        ]
      }
    ],
    review: {
      facts: { by: 'Private test reviewer', date: '2026-11-30', method: 'Compared with synthetic sources' },
      art: { by: 'Private art reviewer', date: '2026-11-30' },
      publication: { by: 'Private publisher', date: '2026-12-01' }
    },
    image: { desktop: 'plate', mobile: null, focus: [0.5, 0.3] },
    assets: {
      plate: {
        status: 'reviewed',
        file: 'test.webp',
        sha256: sha256(pixels),
        alt: 'Test image',
        credit: 'Test',
        rights: 'Test fixture'
      }
    }
  }
}
// Cleared for publication, facts not separately checked.
export function approvedSample(slug = 'b1-fixture') {
  const d = sample(slug)
  d.status = 'approved'
  d.review.facts = null
  return d
}
export async function save(root, d) {
  await writeFile(resolve(root, 'species', d.slug + '.json'), JSON.stringify(d))
}
export async function pilotDrafts(root) {
  for (const [slug, scientificName, key] of [
    ['gadda', 'Esox lucius', '2346633'],
    ['roding', 'Salvelinus alpinus', '4284021'],
    ['torsk', 'Gadus morhua', '8084280']
  ]) {
    const d = sample(slug)
    Object.assign(d, {
      status: 'draft',
      scientificName,
      taxon: { authority: 'gbif', key },
      sources: [],
      review: { facts: null, art: null }
    })
    d.assets.plate.status = 'temporary'
    await save(root, d)
  }
}
