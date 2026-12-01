import { CatalogueAccessError, type CatalogueEntry, type CatalogueReader, type SpeciesProfile } from './catalogue'

const base = '/__compendium_review/'

async function read<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(base + path, {
    signal, mode: 'same-origin', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
    headers: { Accept: 'application/json' },
  })
  if (response.status === 401)
    throw new CatalogueAccessError('Open the local review link printed in the terminal where you started Fiskekartan.')
  if (!response.ok) throw new Error('Review catalogue unavailable')
  return response.json()
}

export const reviewReader: CatalogueReader = {
  artworkBase: base,
  list: signal => read<CatalogueEntry[]>('index', signal),
  async profile(id, signal) {
    const profile = await read<SpeciesProfile | null>('profile/' + id, signal)
    // Keep an unavailable editorial ID within this reader, including seed IDs.
    if (profile?.species_id !== id) throw new Error('Review profile unavailable')
    return profile
  },
}
