/**
 * Lazy data of the hover preview: the saved species (in sort_order) and the public description of ONE pin.
 * Both come from the same permitted reads as the popup (`pin_species` and `pins` under row-level security).
 * The private note is never requested. Mount the hook only once the hover delay has passed; results are
 * cached per backend and pin for a short time, and a response that arrives after the pin changed is ignored.
 */
import { useEffect, useState } from 'react'
import { useSpeciesBackend } from '../../species/SpeciesContext'
import type { PermitRequired, PinPopupBackend, Species, SpeciesBackend } from '../../supabase/backend'
import { usePinPopupBackend } from '../popup/PinPopupContext'

/** Fields the caller already knows about the row it hovers. */
export interface HoverKnown {
  isOwn?: boolean
}

export interface PinHoverData {
  status: 'loading' | 'ready'
  species: Species[]
  description: string | null
  /** From the same permitted pin read; null when unknown. */
  permit: PermitRequired | null
}

const TTL_MS = 30_000
const MAX_ENTRIES = 64
const EMPTY: PinHoverData = { status: 'ready', species: [], description: null, permit: null }

type Entry = { at: number; promise: Promise<PinHoverData> }
const caches = new WeakMap<object, Map<string, Entry>>()

function load(popup: PinPopupBackend | null, species: SpeciesBackend | null, pinId: string, known: HoverKnown | undefined): Promise<PinHoverData> {
  const details = popup ? popup.getPinDetails(pinId).then(r => (r.error ? null : r.pin), () => null) : Promise.resolve(null)
  const fish = species ? species.listPinSpecies(pinId).then(r => (!r.error && r.species ? r.species : []), () => []) : Promise.resolve([])
  return Promise.all([details, fish]).then(([pin, list]) => {
    // A private pin of somebody else is never previewed, whatever the server returned.
    if (pin && pin.visibility === 'private' && known?.isOwn !== true) return EMPTY
    return { status: 'ready', species: list, description: pin?.description?.trim() || null, permit: pin?.permitRequired ?? null }
  })
}

export function readPinHoverData(popup: PinPopupBackend | null, species: SpeciesBackend | null, pinId: string, known?: HoverKnown) {
  const owner = popup ?? species
  if (!owner) return Promise.resolve(EMPTY)
  let cache = caches.get(owner)
  if (!cache) caches.set(owner, cache = new Map())
  const hit = cache.get(pinId)
  if (hit && hit.at > Date.now() - TTL_MS) return hit.promise
  if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value!)
  const entry = { at: Date.now(), promise: load(popup, species, pinId, known) }
  cache.set(pinId, entry)
  void entry.promise.catch(() => { if (cache.get(pinId) === entry) cache.delete(pinId) })
  return entry.promise
}

export function usePinHoverData(pinId: string, known?: HoverKnown): PinHoverData {
  const popup = usePinPopupBackend()
  const species = useSpeciesBackend()
  const isOwn = known?.isOwn
  const [state, setState] = useState<{ pinId: string; data: PinHoverData } | null>(null)
  useEffect(() => {
    let current = true
    readPinHoverData(popup, species, pinId, { isOwn }).then(
      data => { if (current) setState({ pinId, data }) },
      () => { if (current) setState({ pinId, data: EMPTY }) },
    )
    return () => { current = false }
  }, [popup, species, pinId, isOwn])
  return state?.pinId === pinId ? state.data : { ...EMPTY, status: 'loading' }
}
