import { useEffect } from 'react'
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MockMap, failNextMapConstruction, resetMaplibreMock } from '../test/maplibreMock'
import { MAP_MAX_ZOOM, MAP_MIN_ZOOM } from '../config/mapConstants'
import MapLibreContainer, { GENERIC_ERROR_MESSAGE, WEBGL2_ERROR_MESSAGE } from './MapLibreContainer'
import { useMapContext, type MapContextValue } from './MapContext'

vi.mock('maplibre-gl', async () => (await import('../test/maplibreMock')).createMaplibreMock())
vi.mock('../map/maplibreSetup', () => ({}))
vi.mock('maplibre-gl/dist/maplibre-gl.css', () => ({}))

const seen: { value: MapContextValue } = { value: { map: null, mapView: false } }

function Consumer() {
  const value = useMapContext()
  useEffect(() => {
    seen.value = value
  })
  return null
}

function renderContainer() {
  return render(
    <MapLibreContainer styleUrl="x" initialCenter={[0, 0]} initialZoom={1}>
      <Consumer />
    </MapLibreContainer>,
  )
}

describe('MapLibreContainer map context', () => {
  beforeEach(() => resetMaplibreMock())

  it('provides the map instance to children', () => {
    renderContainer()
    expect(seen.value.map).toBe(MockMap.instances[0])
    expect(seen.value.mapView).toBe(false)
  })

  it('tracks mapView across the zoom threshold', () => {
    renderContainer()
    const map = MockMap.instances[0]
    act(() => map.emit('load'))
    act(() => map.emitZoom(4.9))
    expect(seen.value.mapView).toBe(false)
    act(() => map.emitZoom(5))
    expect(seen.value.mapView).toBe(true)
    act(() => map.emitZoom(4))
    expect(seen.value.mapView).toBe(false)
  })

  it('removes the zoom listener on unmount', () => {
    const { unmount } = renderContainer()
    const map = MockMap.instances[0]
    const handler = map.on.mock.calls.find(([type]) => type === 'zoom')![1]
    unmount()
    expect(map.off).toHaveBeenCalledWith('zoom', handler)
    expect(map.remove).toHaveBeenCalled()
  })
})

describe('MapLibreContainer zoom bounds and construction errors', () => {
  beforeEach(() => resetMaplibreMock())
  afterEach(() => {
    resetMaplibreMock()
    vi.restoreAllMocks()
  })

  // Feature: world-map-foundation, Property 6: Zoom bounds enforced at initialisation
  // Validates: Requirement 7 AC-7
  it('sets min and max zoom exactly once, only after load', () => {
    renderContainer()
    const map = MockMap.instances[0]
    expect(map.setMinZoom).not.toHaveBeenCalled()
    expect(map.setMaxZoom).not.toHaveBeenCalled()
    act(() => map.emit('load'))
    expect(map.setMinZoom).toHaveBeenCalledTimes(1)
    expect(map.setMinZoom).toHaveBeenCalledWith(MAP_MIN_ZOOM)
    expect(map.setMaxZoom).toHaveBeenCalledTimes(1)
    expect(map.setMaxZoom).toHaveBeenCalledWith(MAP_MAX_ZOOM)
  })

  // Validates: Requirement 6 AC-12
  it('shows the WebGL2 message and stores no map when WebGL2 is unavailable', () => {
    seen.value = { map: null, mapView: false }
    const onMapReady = vi.fn()
    failNextMapConstruction()
    render(
      <MapLibreContainer styleUrl="x" initialCenter={[0, 0]} initialZoom={1} onMapReady={onMapReady}>
        <Consumer />
      </MapLibreContainer>,
    )
    expect(screen.getByRole('alert').textContent).toContain(WEBGL2_ERROR_MESSAGE)
    expect(seen.value.map).toBeNull()
    expect(MockMap.instances).toHaveLength(0)
    expect(onMapReady).not.toHaveBeenCalled()
  })

  it('shows the generic message and logs other construction errors', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const error = new Error('boom')
    failNextMapConstruction(error)
    renderContainer()
    expect(screen.getByRole('alert').textContent).toContain(GENERIC_ERROR_MESSAGE)
    expect(consoleError).toHaveBeenCalledWith(error)
    expect(MockMap.instances).toHaveLength(0)
  })
})
