import { createContext, useCallback, useContext } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { PROJECTION_TRANSITION_END } from '../config/mapConstants'
import { usePinPopup } from '../pins/popup/PinPopupContext'
import { useProfileNavigation } from '../profile/ProfileNavigationContext'

/** Zoom used when flying to a fishing spot (above PROJECTION_TRANSITION_END, so the map is flat). */
export const SPOT_ZOOM = PROJECTION_TRANSITION_END + 5

/** Flies to a spot without ever zooming out. The one place that knows this rule. */
export function flyToSpot(map: MapLibreMap, latitude: number, longitude: number): void {
  map.flyTo({ center: [longitude, latitude], zoom: Math.max(map.getZoom(), SPOT_ZOOM) })
}

/** Coordinates the caller could already read (own pin, or a public pin); nothing else is ever passed in. */
export interface ViewOnMapTarget {
  latitude: number
  longitude: number
  pinId?: string
}

export interface MapNavigationApi {
  /** False until the map has registered, so no "View on Map" control is shown without a map. */
  available: boolean
  viewOnMap(target: ViewOnMapTarget): void
  /** Called by `MapNavigationBridge` inside MapLibreContainer. */
  register(handler: ((target: ViewOnMapTarget) => void) | null): void
}

export const MapNavigationContext = createContext<MapNavigationApi>({
  available: false,
  viewOnMap: () => {},
  register: () => {},
})

/**
 * "View on Map" for any view: closes the pin popup and the profile view, then flies to the spot.
 * Flying past the Map_View threshold switches the app to Map_View by itself.
 */
export function useViewOnMap(): { available: boolean; viewOnMap(target: ViewOnMapTarget): void } {
  const { available, viewOnMap } = useContext(MapNavigationContext)
  const { closePinPopup } = usePinPopup()
  const { closeProfile } = useProfileNavigation()
  const go = useCallback(
    (target: ViewOnMapTarget) => {
      closePinPopup()
      closeProfile()
      viewOnMap(target)
    },
    [closePinPopup, closeProfile, viewOnMap],
  )
  return { available, viewOnMap: go }
}
