import { createContext, useContext } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'

export interface MapContextValue {
  map: MapLibreMap | null
  /** True when zoom >= UI_PANEL_THRESHOLD. */
  mapView: boolean
}

export const MapContext = createContext<MapContextValue>({ map: null, mapView: false })

export function useMapContext(): MapContextValue {
  return useContext(MapContext)
}
