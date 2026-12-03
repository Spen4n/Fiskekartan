import type { CatalogueEntry, CatalogueReader, SpeciesProfile } from './catalogue'

// Synthetic editorial content. Exercises the public RPC shape without reading a draft.
export const pike: CatalogueEntry = {
  species_id: 2,
  slug: 'gadda',
  scientific_name: 'Esox lucius',
  revision: 1,
  names: { en: 'Northern Pike', sv: 'Gädda', de: 'Hecht' },
  aliases: [{ lang: 'sv', name: 'Test_100% Gädda' }],
  regions: ['europe', 'asia'],
  water_types: ['freshwater'],
}
export const char: CatalogueEntry = {
  ...pike,
  species_id: 6,
  slug: 'roding',
  scientific_name: 'Salvelinus alpinus',
  names: { en: 'Arctic Char', sv: 'Röding' },
  aliases: [],
  regions: ['europe', 'north-america'],
  water_types: ['freshwater', 'saltwater'],
}
export const cod: CatalogueEntry = {
  ...pike,
  species_id: 22,
  slug: 'torsk',
  scientific_name: 'Gadus morhua',
  names: { en: 'Atlantic Cod' },
  aliases: [],
  regions: ['europe'],
  water_types: ['saltwater'],
}
export const entries = [pike, char, cod]
export function sampleProfile(e: CatalogueEntry): SpeciesProfile {
  const image = {
    path: 'compendium/images/' + 'a'.repeat(64) + '.webp',
    width: 100,
    height: 120,
    alt: 'Illustration for ' + e.names.en,
    credit: 'Artist',
    rights: 'Fixture',
  }
  return {
    ...e,
    facts: {
      sizeWeight: {
        lengthCm: [11, 22],
        weightKg: null,
        lengthGap: null,
        weightGap: 'Weight gap in fixture',
        exceptional: 'Regional sample only',
      },
      family: { text: 'Family for ' + e.slug, gap: null },
      diet: { text: 'Diet for ' + e.slug, gap: null },
      habitat: { text: null, gap: 'Habitat gap for ' + e.slug },
    },
    description: 'Description for ' + e.slug,
    distributionHabitat: 'Distribution for ' + e.slug,
    preferredBaits: [],
    artwork: {
      desktop: image,
      mobile: { ...image, path: image.path.replace('a'.repeat(64), 'b'.repeat(64)) },
      focus: [0.5, 0.35],
    },
    sources: [
      {
        title: 'Fixture source',
        url: 'https://example.test/fish',
        accessedOn: '2026-11-30',
        fields: ['family'],
      },
    ],
    readiness: 'verified',
    factsReviewedOn: '2026-11-30',
    artReviewedOn: null,
  }
}
export const sampleReader: CatalogueReader = {
  list: async () => entries,
  profile: async (id) => {
    const e = entries.find((row) => row.species_id === id)
    return e ? sampleProfile(e) : null
  },
}
