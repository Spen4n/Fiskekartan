import { useEffect, useRef, useState, type ReactNode } from 'react'
import '../map/maplibreSetup'
import { GPUInitializationError, Map as MapLibreMap } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { MAP_MAX_ZOOM, MAP_MIN_ZOOM } from '../config/mapConstants'
import { isMapView, nextMapView } from '../map/mapViewState'
import { MapContext } from './MapContext'

export const WEBGL2_ERROR_MESSAGE =
  "The map can't be displayed. Fiskekartan needs WebGL2, which this browser or device doesn't support or has turned off. Please try an up-to-date browser, or turn on hardware acceleration in your browser settings."
export const GENERIC_ERROR_MESSAGE = "The map couldn't be loaded. Please reload the page."

export interface MapLibreContainerProps {
  /** Style JSON URL. Until Phase 6 this is the public OpenFreeMap Liberty style. */
  styleUrl: string
  /** [lng, lat] */
  initialCenter: [number, number]
  initialZoom: number
  /** Called once the map instance exists (seam for MapContext in task 3.2). */
  onMapReady?: (map: MapLibreMap) => void
  /** Rendered above the map canvas inside the container. */
  children?: ReactNode
}

const containerStyle = {
  position: 'fixed',
  inset: 0,
  zIndex: 1,
  background: 'transparent',
} as const

const errorStyle = {
  position: 'fixed',
  inset: 0,
  zIndex: 1,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: '24px',
  boxSizing: 'border-box',
  textAlign: 'center',
  color: '#e8dfc8',
  fontSize: '1.125rem',
  lineHeight: 1.5,
} as const

function MapLibreContainer({
  styleUrl,
  initialCenter,
  initialZoom,
  onMapReady,
  children,
}: MapLibreContainerProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const onMapReadyRef = useRef(onMapReady)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [mapInstance, setMapInstance] = useState<MapLibreMap | null>(null)
  const [mapView, setMapView] = useState(false)

  useEffect(() => {
    onMapReadyRef.current = onMapReady
  })

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    let map: MapLibreMap
    try {
      map = new MapLibreMap({
        container,
        style: styleUrl,
        center: initialCenter,
        zoom: initialZoom,
      })
    } catch (error) {
      if (error instanceof GPUInitializationError) {
        setErrorMessage(WEBGL2_ERROR_MESSAGE)
      } else {
        console.error(error)
        setErrorMessage(GENERIC_ERROR_MESSAGE)
      }
      return
    }

    mapRef.current = map
    setErrorMessage(null)
    setMapInstance(map)

    const handleZoom = () => {
      const zoom = map.getZoom()
      setMapView((current) => nextMapView(current, zoom))
    }

    map.on('style.load', () => {
      map.setProjection({ type: 'globe' })
    })
    map.on('load', () => {
      map.setMinZoom(MAP_MIN_ZOOM)
      map.setMaxZoom(MAP_MAX_ZOOM)
      setMapView(isMapView(map.getZoom()))
    })
    map.on('zoom', handleZoom)
    onMapReadyRef.current?.(map)

    return () => {
      map.off('zoom', handleZoom)
      map.remove()
      setMapInstance(null)
      if (mapRef.current === map) mapRef.current = null
    }
    // The map is created once; props are initial values only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (errorMessage) {
    return (
      <div role="alert" style={errorStyle}>
        <p style={{ maxWidth: '36rem' }}>{errorMessage}</p>
      </div>
    )
  }

  return (
    <div ref={containerRef} style={containerStyle}>
      <MapContext.Provider value={{ map: mapInstance, mapView }}>{children}</MapContext.Provider>
    </div>
  )
}

export default MapLibreContainer
