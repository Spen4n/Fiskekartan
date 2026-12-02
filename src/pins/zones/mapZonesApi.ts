import type { SupabaseClient } from '@supabase/supabase-js'
import { FLOTET_V1 } from '../../pin-design/defaults.ts'
import type { PinDesign } from '../../pin-design/types.ts'
import { validatePinDesign } from '../../pin-design/validatePinDesign.ts'
import type { OwnPin, Species } from '../../supabase/backend.ts'
import type { MapCell } from './mapGrid.ts'

export const PUBLIC_PINS = 1
export const PRIVATE_PINS = 2
export const FAVORITE_PINS = 4
export const ALL_PINS = PUBLIC_PINS | PRIVATE_PINS | FAVORITE_PINS

export interface MapSpot extends Pick<OwnPin, 'id' | 'name' | 'latitude' | 'longitude' | 'pinType' | 'visibility' | 'permitRequired'> {
  isOwn: boolean
  popularity: number
  creator: string | null
  design: PinDesign
}
export interface MapZone { zone: number; total: number; spot: MapSpot }
export interface ZonePage {
  total: number
  leader: MapSpot | null
  /** Added by the map preview migration. Earlier servers still serve the area panel. */
  topSpots?: Pick<MapSpot, 'id' | 'name'>[]
  original?: { creator: string; favourites: number } | null
  spots: Pick<MapSpot,'id' | 'name' | 'isOwn' | 'visibility'>[]
  next: string | null
  species: Species[]
}
export interface MapZonesBackend {
  list(cells: MapCell[], filter: number, signal: AbortSignal): Promise<MapZone[]>
  detail(cells: MapCell[], filter: number, zone: number, after: string | null, signal: AbortSignal): Promise<ZonePage>
  /**
   * Designs of up to 50 listed spots (existing get_pin_owner_info: owner's design for normal pins, the
   * frozen snapshot for the caller's own copies). Invalid designs fall back to the default. Optional.
   */
  designs?(ids: string[], signal: AbortSignal): Promise<Map<string, PinDesign>>
}

function safeDesign(spot: MapSpot): MapSpot {
  const parsed = validatePinDesign(spot.design)
  return { ...spot, design: parsed.ok ? parsed.value : FLOTET_V1 }
}

export function createMapZonesBackend(client: SupabaseClient): MapZonesBackend {
  return {
    async list(cells, filter, signal) {
      const { data, error } = await client.rpc('get_map_zones', { p_cells: cells, p_filter: filter }).abortSignal(signal)
      if (error) throw error
      return ((data ?? []) as MapZone[]).map(row => ({ ...row, spot: safeDesign(row.spot) }))
    },
    async detail(cells, filter, zone, after, signal) {
      const { data, error } = await client.rpc('get_map_zone_detail', {
        p_cells: cells, p_filter: filter, p_zone: zone, p_after: after,
      }).abortSignal(signal)
      if (error) throw error
      const page = data as ZonePage
      return { ...page, leader: page.leader ? safeDesign(page.leader) : null }
    },
    async designs(ids, signal) {
      const result = new Map<string, PinDesign>()
      if (ids.length === 0) return result
      const { data, error } = await client.rpc('get_pin_owner_info', { p_pin_ids: ids.slice(0, 50) }).abortSignal(signal)
      if (error) throw error
      for (const row of (data ?? []) as Array<{ pin_id: string; design_data: unknown }>) {
        const parsed = validatePinDesign(row.design_data)
        result.set(row.pin_id, parsed.ok ? parsed.value : FLOTET_V1)
      }
      return result
    },
  }
}
