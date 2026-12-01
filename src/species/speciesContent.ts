/**
 * One shared resolver for the species content shown next to pins (gallery thumbnails and the compact
 * species view). The reader is chosen by mode:
 *  - normal mode: `backend.catalogue` only. The database returns published profiles only (B1), so an
 *    unpublished species resolves to `unavailable` even when its id or slug is known.
 *  - local review mode (`npm run dev:compendium`): the explicit review reader, status `review`.
 * Nothing is fabricated: a missing fact stays `null` and the UI shows a neutral text.
 */
import { useEffect, useState } from 'react'
import { catalogueImage, type CatalogueReader, type SpeciesProfile } from './catalogue'
import { isReviewMode } from './reviewMode'
import { reviewReader } from './reviewReader'
import { useSpeciesBackend } from './SpeciesContext'
import type { SpeciesBackend } from '../supabase/backend'

export interface SpeciesFacts {
  /** e.g. "11–22 cm · 1–2 kg"; null when the profile has no verified size. */
  size: string | null
  habitat: string | null
  diet: string | null
  /** Preferred bait categories from the profile. Empty when none are present. */
  baits: string[]
}
/**
 * subject is the recorded subject box as fractions of the image (the profile's subjectBand gives the
 * vertical extent; the horizontal extent is not recorded, so x=0, w=1). Absent for older plates.
 */
export interface SpeciesIllustration {
  url: string
  width: number
  height: number
  subject?: { x: number; y: number; w: number; h: number }
}
export type SpeciesContent =
  | {
      status: 'published' | 'review'
      names: Record<string, string>
      scientificName: string
      facts: SpeciesFacts
      /** The profile illustration (desktop habitat artwork) with its recorded subject bounds, or null. */
      illustration: SpeciesIllustration | null
    }
  | { status: 'unavailable' }
export type SpeciesContentState = SpeciesContent | { status: 'loading' }

export interface ContentSource {
  mode: 'published' | 'review'
  reader: CatalogueReader | null
}

export function selectContentSource(review: boolean, backend: SpeciesBackend | null): ContentSource {
  return review
    ? { mode: 'review', reader: reviewReader }
    : { mode: 'published', reader: backend?.catalogue ?? null }
}
export function useContentSource(): ContentSource {
  const backend = useSpeciesBackend()
  return selectContentSource(isReviewMode(), backend)
}

const range = (pair: [number, number] | null, unit: string) =>
  pair ? `${pair[0] === pair[1] ? pair[0] : pair.join('–')} ${unit}` : null
function toIllustration(profile: SpeciesProfile, source: ContentSource): SpeciesIllustration | null {
  const { desktop, subjectBand: band } = profile.artwork
  const url = catalogueImage(desktop.path, source.reader?.artworkBase ?? import.meta.env.BASE_URL)
  if (!url) return null
  const valid = band && band[0] >= 0 && band[0] < band[1] && band[1] <= 1
  return {
    url,
    width: desktop.width,
    height: desktop.height,
    ...(valid && { subject: { x: 0, y: band[0], w: 1, h: band[1] - band[0] } }),
  }
}
function toContent(profile: SpeciesProfile, source: ContentSource): SpeciesContent {
  const size = profile.facts.sizeWeight
  const text = (t: string | null) => (t && t.trim() ? t : null)
  const sizeText = [range(size.lengthCm, 'cm'), range(size.weightKg, 'kg')].filter(Boolean).join(' · ')
  return {
    status: source.mode,
    names: profile.names,
    scientificName: profile.scientific_name,
    facts: {
      size: sizeText || null,
      habitat: text(profile.facts.habitat.text),
      diet: text(profile.facts.diet.text),
      baits: profile.preferredBaits.map((b) => b.category).filter(Boolean),
    },
    illustration: toIllustration(profile, source),
  }
}

interface Entry {
  promise: Promise<SpeciesContent>
  value?: SpeciesContent
  failedAt?: number
}
const RETRY_AFTER_MS = 30_000
// Per reader, so content read through the review reader can never be served in normal mode.
const caches = new WeakMap<CatalogueReader, Map<number, Entry>>()
const detached = new AbortController().signal

export function resolveSpeciesContent(source: ContentSource, speciesId: number): Entry | null {
  const { reader } = source
  if (!reader) return null
  let cache = caches.get(reader)
  if (!cache) caches.set(reader, (cache = new Map()))
  let entry = cache.get(speciesId)
  if (entry?.failedAt !== undefined && Date.now() - entry.failedAt > RETRY_AFTER_MS) entry = undefined
  if (!entry) {
    const created: Entry = {
      promise: reader.profile(speciesId, detached).then(
        (profile) => {
          const value: SpeciesContent = profile && profile.species_id === speciesId ? toContent(profile, source) : { status: 'unavailable' }
          created.value = value
          return value
        },
        () => {
          // A failure is remembered briefly (no retry loop while rendering), then read again.
          const value: SpeciesContent = { status: 'unavailable' }
          created.value = value
          created.failedAt = Date.now()
          return value
        }
      ),
    }
    cache.set(speciesId, (entry = created))
  }
  return entry
}
export function clearSpeciesContentCache(reader: CatalogueReader) {
  caches.delete(reader)
}

/** Content of one species, or `loading` while it is read. `enabled=false` makes no request. */
export function useSpeciesContent(speciesId: number, enabled = true): SpeciesContentState {
  const source = useContentSource()
  const { reader } = source
  const [settled, setSettled] = useState<{ reader: CatalogueReader | null; id: number; content: SpeciesContent } | null>(null)
  const entry = enabled ? resolveSpeciesContent(source, speciesId) : null
  useEffect(() => {
    let current = true // generation guard: a newer species id or reader discards this answer
    if (entry && entry.value === undefined)
      void entry.promise.then((content) => {
        if (current) setSettled({ reader, id: speciesId, content })
      })
    return () => {
      current = false
    }
  }, [entry, reader, speciesId])
  if (!enabled) return { status: 'loading' }
  if (!reader) return { status: 'unavailable' }
  if (entry?.value) return entry.value
  if (settled && settled.reader === reader && settled.id === speciesId) return settled.content
  return { status: 'loading' }
}
