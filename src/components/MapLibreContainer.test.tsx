import { useEffect } from 'react'
import { act, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MockMap, failNextMapConstruction, resetMaplibreMock } from '../test/maplibreMock'
import { MAP_MAX_ZOOM, MAP_MIN_ZOOM } from '../config/mapConstants'
import MapLibreContainer, { GENERIC_ERROR_MESSAGE, WEBGL2_ERROR_MESSAGE } from './MapLibreContainer'
import { useMapContext, type MapContextValue } from './MapContext'

vi.mock('maplibre-gl', async () => (await import('../test/maplibreMock')).createMaplibreMock())
vi.mock('../map/maplibreSetup', () => ({}))
vi.mock('maplibre-gl/dist/maplibre-gl.css', () => ({}))

const BASE_STYLE = {
  version: 8,
  sources: {},
  layers: [{ id: 'bg', type: 'background' }],
}

function stubFetchOk() {
  const fetchMock = vi.fn(async () => ({ ok: true, json: async () => structuredClone(BASE_STYLE) }))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const seen: { value: MapContextValue } = { value: { map: null, mapView: false } }

function Consumer() {
  const value = useMapContext()
  useEffect(() => {
    seen.value = value
  })
  return null
}

async function renderContainer() {
  const result = render(
    <MapLibreContainer styleUrl="x" initialCenter={[0, 0]} initialZoom={1}>
      <Consumer />
    </MapLibreContainer>,
  )
  await waitFor(() => expect(MockMap.instances).toHaveLength(1))
  return result
}

describe('MapLibreContainer map context', () => {
  beforeEach(() => {
    resetMaplibreMock()
    stubFetchOk()
  })

  it('provides the map instance to children', async () => {
    await renderContainer()
    await waitFor(() => expect(seen.value.map).toBe(MockMap.instances[0]))
    expect(seen.value.mapView).toBe(false)
  })

  it('tracks mapView across the zoom threshold', async () => {
    await renderContainer()
    const map = MockMap.instances[0]
    act(() => map.emit('load'))
    act(() => map.emitZoom(2.9))
    expect(seen.value.mapView).toBe(false)
    act(() => map.emitZoom(3))
    expect(seen.value.mapView).toBe(true)
    act(() => map.emitZoom(2))
    expect(seen.value.mapView).toBe(false)
  })

  it('reports Map_View changes through onMapViewChange', async () => {
    const onMapViewChange = vi.fn()
    render(
      <MapLibreContainer styleUrl="x" initialCenter={[0, 0]} initialZoom={1} onMapViewChange={onMapViewChange}>
        <Consumer />
      </MapLibreContainer>,
    )
    await waitFor(() => expect(MockMap.instances).toHaveLength(1))
    expect(onMapViewChange).toHaveBeenLastCalledWith(false)
    const map = MockMap.instances[0]
    act(() => map.emit('load'))
    act(() => map.emitZoom(3))
    expect(onMapViewChange).toHaveBeenLastCalledWith(true)
    const calls = onMapViewChange.mock.calls.length
    act(() => map.emitZoom(4))
    expect(onMapViewChange.mock.calls.length).toBe(calls)
    act(() => map.emitZoom(2))
    expect(onMapViewChange).toHaveBeenLastCalledWith(false)
  })
  it('removes the zoom listener on unmount', async () => {
    const { unmount } = await renderContainer()
    const map = MockMap.instances[0]
    const handler = map.on.mock.calls.find(([type]) => type === 'zoom')![1]
    unmount()
    expect(map.off).toHaveBeenCalledWith('zoom', handler)
    expect(map.remove).toHaveBeenCalled()
  })
})

describe('MapLibreContainer zoom bounds and construction errors', () => {
  beforeEach(() => {
    resetMaplibreMock()
    stubFetchOk()
  })
  afterEach(() => {
    resetMaplibreMock()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  // Feature: world-map-foundation, Property 6: Zoom bounds enforced at initialisation
  // Validates: Requirement 7 AC-7
  it('sets min and max zoom exactly once, only after load', async () => {
    await renderContainer()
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
  it('shows the WebGL2 message and stores no map when WebGL2 is unavailable', async () => {
    seen.value = { map: null, mapView: false }
    const onMapReady = vi.fn()
    failNextMapConstruction()
    render(
      <MapLibreContainer styleUrl="x" initialCenter={[0, 0]} initialZoom={1} onMapReady={onMapReady}>
        <Consumer />
      </MapLibreContainer>,
    )
    expect((await screen.findByRole('alert')).textContent).toContain(WEBGL2_ERROR_MESSAGE)
    expect(seen.value.map).toBeNull()
    expect(MockMap.instances).toHaveLength(0)
    expect(onMapReady).not.toHaveBeenCalled()
  })

  it('shows the generic message and logs other construction errors', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const error = new Error('boom')
    failNextMapConstruction(error)
    render(<MapLibreContainer styleUrl="x" initialCenter={[0, 0]} initialZoom={1} />)
    expect((await screen.findByRole('alert')).textContent).toContain(GENERIC_ERROR_MESSAGE)
    expect(consoleError).toHaveBeenCalledWith(error)
    expect(MockMap.instances).toHaveLength(0)
  })
})

describe('MapLibreContainer style loading', () => {
  beforeEach(() => {
    resetMaplibreMock()
    stubFetchOk()
  })
  afterEach(() => {
    resetMaplibreMock()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  // Validates: Requirements 1 AC-2, 6 AC-7
  it('constructs the map with the built style and leaves the projection to the style', async () => {
    await renderContainer()
    const map = MockMap.instances[0]
    const style = (map.options as { style: { layers: { id: string }[] } }).style
    expect(style.layers.some((layer) => layer.id === 'continent-label')).toBe(true)
    act(() => map.emit('style.load'))
    act(() => map.emit('load'))
    expect(map.setProjection).not.toHaveBeenCalled()
  })

  it('shows the generic message when the style request fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('network') }))
    render(<MapLibreContainer styleUrl="x" initialCenter={[0, 0]} initialZoom={1} />)
    expect((await screen.findByRole('alert')).textContent).toContain(GENERIC_ERROR_MESSAGE)
    expect(MockMap.instances).toHaveLength(0)
  })
})