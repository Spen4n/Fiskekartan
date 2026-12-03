import type { SupabaseClient } from '@supabase/supabase-js'

export const regions = {
  europe: 'Europe',
  asia: 'Asia',
  africa: 'Africa',
  'north-america': 'North America',
  'south-america': 'South America',
  oceania: 'Oceania',
  antarctica: 'Antarctica',
} as const
export type Region = keyof typeof regions
export type Water = 'freshwater' | 'saltwater'
export type FishLanguage = 'en' | 'sv'
export interface CatalogueEntry {
  species_id: number
  slug: string
  scientific_name: string
  revision: number
  names: Record<string, string>
  aliases: { lang: string; name: string }[]
  regions: Region[]
  water_types: Water[]
}
export interface CatalogueImage {
  path: string
  width: number
  height: number
  alt: string
  credit: string
  rights: string
}
export interface FactText {
  text: string | null
  gap: string | null
}
export interface SpeciesProfile extends CatalogueEntry {
  facts: {
    sizeWeight: {
      lengthCm: [number, number] | null
      lengthGap: string | null
      weightKg: [number, number] | null
      weightGap: string | null
      exceptional: string | null
    }
    family: FactText
    diet: FactText
    habitat: FactText
  }
  description: string
  distributionHabitat: string
  preferredBaits: { category: string; description: string; illustration: CatalogueImage }[]
  artwork: { desktop: CatalogueImage; mobile: CatalogueImage | null; focus: [number, number]; subjectBand?: [number, number] }
  sources: { title: string; url: string; accessedOn: string; fields: string[] }[]
  /** Absent for editorial-review drafts, which are not published. */
  readiness?: 'approved' | 'verified'
  factsReviewedOn: string | null
  artReviewedOn: string | null
}
export class CatalogueAccessError extends Error {}

export interface CatalogueReader {
  artworkBase?: string
  list(signal: AbortSignal): Promise<CatalogueEntry[]>
  profile(id: number, signal: AbortSignal): Promise<SpeciesProfile | null>
}

export function createCatalogueReader(client: SupabaseClient): CatalogueReader {
  return {
    async list(signal) {
      const entries: CatalogueEntry[] = []
      let after = 0
      // An API row cap may be smaller than the requested page. Only an empty page ends the scan.
      for (;;) {
        signal.throwIfAborted()
        const { data, error } = await client
          .rpc('list_compendium_species', { p_after: after, p_limit: 100 })
          .abortSignal(signal)
        if (error || !Array.isArray(data)) throw new Error('Catalogue unavailable')
        if (!data.length) return entries
        for (const row of data as CatalogueEntry[]) {
          if (!Number.isSafeInteger(row.species_id) || row.species_id <= after)
            throw new Error('Invalid catalogue order')
          entries.push(row)
          after = row.species_id
        }
      }
    },
    async profile(id, signal) {
      const { data, error } = await client
        .rpc('get_compendium_profile', { p_species_id: id })
        .abortSignal(signal)
      if (error || (data !== null && data?.species_id !== id)) throw new Error('Profile unavailable')
      return data as SpeciesProfile | null
    },
  }
}
export const commonName = (entry: CatalogueEntry, lang: FishLanguage) => entry.names[lang] || entry.names.en
const fold = (s: string) => s.trim().normalize('NFC').toLowerCase()
export function filterCatalogue(
  entries: CatalogueEntry[],
  lang: FishLanguage,
  query: string,
  region: Region | 'global',
  water: Water | 'both'
) {
  const term = fold(query)
  const collator = new Intl.Collator(lang, { sensitivity: 'accent' })
  return entries
    .filter(
      (e) =>
        (region === 'global' || e.regions.includes(region)) &&
        (water === 'both' || e.water_types.includes(water)) &&
        (!term ||
          [e.scientific_name, ...Object.values(e.names), ...e.aliases.map((a) => a.name)].some((s) =>
            fold(s).includes(term)
          ))
    )
    .sort((a, b) => collator.compare(commonName(a, lang), commonName(b, lang)) || a.species_id - b.species_id)
}
export function catalogueImage(path: string, base = '/') {
  return /^compendium\/images\/[a-f0-9]{64}\.webp$/.test(path) ? base + path : undefined
}

export interface Filters {
  query: string
  region: Region | 'global'
  water: Water | 'both'
}
export const initialFilters: Filters = { query: '', region: 'global', water: 'both' }
