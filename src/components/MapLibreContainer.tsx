import { useEffect, useRef, useState, type ReactNode } from 'react'
import '../map/maplibreSetup'
import { GPUInitializationError, Map as MapLibreMap } from 'maplibre-gl'
import type { StyleSpecification } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { MAP_MAX_ZOOM, MAP_MIN_ZOOM } from '../config/mapConstants'
import { applyMapTheme, type MapTheme } from '../map/mapTheme'
import { buildMapStyle } from '../map/buildMapStyle'
import { attachContinentLabelLimbFade } from '../map/continentLabelLimbFade'
import { isMapView, nextMapView } from '../map/mapViewState'
import { MapContext } from './MapContext'

export const WEBGL2_ERROR_MESSAGE =
  "The map can't be displayed. Fiskekartan needs WebGL2, which this browser or device doesn't support or has turned off. Please try an up-to-date browser, or turn on hardware acceleration in your browser settings."
export const GENERIC_ERROR_MESSAGE = "The map couldn't be loaded. Please reload the page."

export interface MapLibreContainerProps {
  /** Base style JSON URL. Fetched, then passed through buildMapStyle. */
  styleUrl: string
  /** [lng, lat] */
  initialTheme?: MapTheme
  initialCenter: [number, number]
  initialZoom: number
  /** Called once the map instance exists (seam for MapContext in task 3.2). */
  onMapReady?: (map: MapLibreMap) => void
  /** Called with the current Map_View state on mount and whenever it changes. */
  onMapViewChange?: (mapView: boolean) => void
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
  initialTheme = 'base',
  initialCenter,
  initialZoom,
  onMapReady,
  onMapViewChange,
  children,
}: MapLibreContainerProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const onMapReadyRef = useRef(onMapReady)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [mapInstance, setMapInstance] = useState<MapLibreMap | null>(null)
  const [mapView, setMapView] = useState(false)

  const onMapViewChangeRef = useRef(onMapViewChange)

  useEffect(() => {
    onMapReadyRef.current = onMapReady
    onMapViewChangeRef.current = onMapViewChange
  })

  useEffect(() => {
    onMapViewChangeRef.current?.(mapView)
  }, [mapView])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const abort = new AbortController()
    let map: MapLibreMap | null = null
    let handleZoom: (() => void) | null = null
    let detachLimbFade: (() => void) | null = null

    const start = async () => {
      let builtStyle
      try {
        const res = await fetch(styleUrl, { signal: abort.signal })
        if (!res.ok) throw new Error(`Style request failed with status ${res.status}`)
        const base = buildMapStyle((await res.json()) as StyleSpecification)
        const atlasUrl = new URL('relief/materials', res.url || new URL(styleUrl, document.baseURI)).href
        builtStyle = applyMapTheme(base, initialTheme, atlasUrl)
      } catch (error) {
        if (abort.signal.aborted) return
        console.error(error)
        setErrorMessage(GENERIC_ERROR_MESSAGE)
        return
      }
      if (abort.signal.aborted) return

      let created: MapLibreMap
      try {
        created = new MapLibreMap({
          container,
          style: builtStyle,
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

      map = created
      detachLimbFade = attachContinentLabelLimbFade(created)
      mapRef.current = created
      setErrorMessage(null)
      setMapInstance(created)

      const onZoom = () => {
        const zoom = created.getZoom()
        setMapView((current) => nextMapView(current, zoom))
      }
      handleZoom = onZoom

      // Projection comes from the style (globe-to-mercator blend); not set here.
      created.on('load', () => {
        created.setMinZoom(MAP_MIN_ZOOM)
        created.setMaxZoom(MAP_MAX_ZOOM)
        setMapView(isMapView(created.getZoom()))
      })
      created.on('zoom', onZoom)
      onMapReadyRef.current?.(created)
    }
    void start()

    return () => {
      abort.abort()
      if (map) {
        if (handleZoom) map.off('zoom', handleZoom)
        detachLimbFade?.()
        map.remove()
        if (mapRef.current === map) mapRef.current = null
      }
      setMapInstance(null)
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
