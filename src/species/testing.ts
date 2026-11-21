/** Test helpers: a small species register and a fake SpeciesBackend. Not used by the app. */
import { vi } from 'vitest'
import type { Species, SpeciesBackend } from '../supabase/backend'

/**
 * Case-insensitive but diacritic-sensitive, like the database search: lower(normalize(x, NFC)).
 * å, ä and ö stay distinct letters ("gadda" does not match "Gädda").
 */
export function normalizeText(text: string): string {
  return text.normalize('NFC').toLowerCase().trim()
}

export const PERCH: Species = {
  id: 1,
  slug: 'abborre',
  scientificName: 'Perca fluviatilis',
  nameEn: 'European perch',
  nameSv: 'Abborre',
}
export const PIKE: Species = {
  id: 2,
  slug: 'gadda',
  scientificName: 'Esox lucius',
  nameEn: 'Northern pike',
  nameSv: 'Gädda',
}
export const TROUT: Species = {
  id: 3,
  slug: 'oring',
  scientificName: 'Salmo trutta',
  nameEn: 'Brown trout',
  nameSv: 'Öring',
}
export const CHAR: Species = {
  id: 4,
  slug: 'roding',
  scientificName: 'Salvelinus alpinus',
  nameEn: 'Arctic char',
  nameSv: 'Röding',
}
export const GARFISH: Species = {
  id: 5,
  slug: 'hornfisk',
  scientificName: 'Belone belone',
  nameEn: 'Garfish',
  nameSv: 'Hornfisk',
}
export const ALL_SPECIES = [CHAR, TROUT, PERCH, PIKE, GARFISH]

/** Aliases in the fake register (species id -> [language, alias text]). */
const ALIASES: Record<number, Array<[string, string]>> = {
  [GARFISH.id]: [['sv', 'Näbbgädda']],
}

export function fakeSpeciesBackend(overrides: Partial<SpeciesBackend> = {}) {
  const backend: SpeciesBackend = {
    listSpecies: vi.fn(async () => ({
      species: [...ALL_SPECIES].sort((a, b) => a.nameEn.localeCompare(b.nameEn)),
      error: null,
    })),
    getSpecies: vi.fn(async (id: number) => ({
      species: ALL_SPECIES.find((s) => s.id === id) ?? null,
      error: null,
    })),
    searchSpecies: vi.fn(async (query: string) => {
      const q = normalizeText(query)
      // Like the database: the best match per species decides matched_lang / matched_name.
      // Exact > prefix > mid-word; then established name > alias > scientific; then en, sv, other.
      const found: Array<{ species: Species; prefix: boolean }> = []
      if (!q) return { species: [], error: null }
      for (const s of ALL_SPECIES) {
        const candidates = [
          { lang: 'en', text: s.nameEn, name: s.nameEn as string | null, kind: 0 },
          { lang: 'sv', text: s.nameSv, name: s.nameSv as string | null, kind: 0 },
          ...(ALIASES[s.id] ?? []).map(([lang, alias]) => ({ lang, text: alias, name: alias as string | null, kind: 1 })),
          { lang: 'sci', text: s.scientificName, name: null, kind: 2 },
        ]
          .filter((c) => normalizeText(c.text).includes(q))
          .map((c) => {
            const n = normalizeText(c.text)
            return { ...c, rank: n === q ? 0 : n.startsWith(q) ? 1 : 2 }
          })
          .sort((a, b) => a.rank - b.rank || a.kind - b.kind)
        const best = candidates[0]
        if (best) {
          found.push({
            species: { ...s, matchedLang: best.lang, matchedName: best.name },
            prefix: best.rank < 2,
          })
        }
      }
      found.sort((a, b) => Number(b.prefix) - Number(a.prefix) || a.species.nameEn.localeCompare(b.species.nameEn))
      return { species: found.map((f) => f.species).slice(0, 10), error: null }
    }),
    listPinSpecies: vi.fn(async () => ({ species: [], error: null })),
    ...overrides,
  }
  return backend
}
