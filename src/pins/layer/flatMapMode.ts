import { useCallback, useSyncExternalStore } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { PROJECTION_TRANSITION_END } from '../../config/mapConstants'

/** Flat_Map_Mode: the projection transition has finished (zoom >= PROJECTION_TRANSITION_END). */
export function isFlatMapMode(zoom: number): boolean {
  return zoom >= PROJECTION_TRANSITION_END
}

/** True while the map is in Flat_Map_Mode. False when there is no map yet. */
export function useFlatMapMode(map: MapLibreMap | null): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (!map) return () => {}
      map.on('zoom', onChange)
      map.on('zoomend', onChange)
      return () => {
        map.off('zoom', onChange)
        map.off('zoomend', onChange)
      }
    },
    [map],
  )
  const getSnapshot = useCallback(() => (map ? isFlatMapMode(map.getZoom()) : false), [map])
  return useSyncExternalStore(subscribe, getSnapshot, () => false)
}
