import type { SupabaseClient } from '@supabase/supabase-js'
import { validatePinDesign } from '../../pin-design/validatePinDesign.ts'
import type { PinDesign } from '../../pin-design/types.ts'

export interface SavedSpot {
  id: string
  name: string
  type: 'normal' | 'favorite'
  visibility: 'public' | 'private'
  latitude: number
  longitude: number
  design: PinDesign
}
export interface FavouritePage { spots: SavedSpot[]; next: string | null }
export interface FavouritesBackend {
  savedId(pinId: string): Promise<string | null>
  saveCopy(originalId: string): Promise<string>
  setOwned(pinId: string, saved: boolean): Promise<void>
  list(after: string | null, signal: AbortSignal): Promise<FavouritePage>
}

interface FavouriteRow {
  pin_id: string
  name: string
  pin_type: SavedSpot['type']
  visibility: SavedSpot['visibility']
  latitude: number
  longitude: number
  design_data: unknown
}
export const FAVOURITES_PAGE = 24

export function createFavouritesBackend(client: SupabaseClient): FavouritesBackend {
  return {
    async savedId(pinId) {
      const { data, error } = await client.rpc('get_my_favorite', { p_pin_id: pinId })
      if (error) throw error
      return data
    },
    async saveCopy(originalId) {
      const { data, error } = await client.rpc('favorite_pin', { p_original_id: originalId })
      if (error) throw error
      if (typeof data !== 'string') throw new Error('Missing saved copy id')
      return data
    },
    async setOwned(pinId, saved) {
      const { error } = await client.rpc('set_owned_favorite', { p_pin_id: pinId, p_saved: saved })
      if (error) throw error
    },
    async list(after, signal) {
      const { data, error } = await client.rpc('list_my_favorites', {
        p_after: after, p_limit: FAVOURITES_PAGE + 1,
      }).abortSignal(signal)
      if (error) throw error
      const rows = (data ?? []) as FavouriteRow[]
      const spots = rows.slice(0, FAVOURITES_PAGE).map(row => {
        const design = validatePinDesign(row.design_data)
        if (!design.ok) throw new Error('Invalid saved pin design')
        return { id: row.pin_id, name: row.name, type: row.pin_type, visibility: row.visibility,
          latitude: row.latitude, longitude: row.longitude, design: design.value }
      })
      return { spots, next: rows.length > FAVOURITES_PAGE ? spots[spots.length - 1].id : null }
    },
  }
}
