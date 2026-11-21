import { useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useMapContext } from '../components/MapContext'
import { flyToSpot, MapNavigationContext, type MapNavigationApi, type ViewOnMapTarget } from './MapNavigationContext'

/** Wraps the app (outside MapLibreContainer) so popups and profiles can reach the map's handler. */
export default function MapNavigationProvider({ children }: { children: ReactNode }) {
  const handler = useRef<((target: ViewOnMapTarget) => void) | null>(null)
  const [available, setAvailable] = useState(false)
  const register = useCallback((fn: ((target: ViewOnMapTarget) => void) | null) => {
    handler.current = fn
    setAvailable(fn !== null)
  }, [])
  const viewOnMap = useCallback((target: ViewOnMapTarget) => handler.current?.(target), [])
  const value = useMemo<MapNavigationApi>(() => ({ available, viewOnMap, register }), [available, viewOnMap, register])
  return <MapNavigationContext.Provider value={value}>{children}</MapNavigationContext.Provider>
}

/** Child of MapLibreContainer: registers the fly-to handler once the map exists. Renders nothing. */
export function MapNavigationBridge() {
  const { map } = useMapContext()
  const { register } = useContext(MapNavigationContext)
  useEffect(() => {
    if (!map) return
    register((target) => flyToSpot(map, target.latitude, target.longitude))
    return () => register(null)
  }, [map, register])
  return null
}
