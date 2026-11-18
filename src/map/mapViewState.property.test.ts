import { createElement, useEffect } from 'react'
import { act, cleanup, render, waitFor } from '@testing-library/react'
import fc from 'fast-check'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAP_MAX_ZOOM, MAP_MIN_ZOOM, UI_PANEL_THRESHOLD } from '../config/mapConstants'
import { MockMap, resetMaplibreMock } from '../test/maplibreMock'
import MapLibreContainer from '../components/MapLibreContainer'
import { useMapContext } from '../components/MapContext'
import { isMapView, nextMapView } from './mapViewState'

vi.mock('maplibre-gl', async () => (await import('../test/maplibreMock')).createMaplibreMock())
vi.mock('../map/maplibreSetup', () => ({}))
vi.mock('maplibre-gl/dist/maplibre-gl.css', () => ({}))

const zoomArb = fc.double({ min: MAP_MIN_ZOOM, max: MAP_MAX_ZOOM, noNaN: true })

// Feature: world-map-foundation, Property 1: mapView state matches zoom threshold
// Validates: Requirements 5 AC-1, 5 AC-2, 5 AC-6
describe('Property 1: mapView state matches zoom threshold', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => ({ version: 8, sources: {}, layers: [] }) })),
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    cleanup()
    resetMaplibreMock()
  })

  it('folding any zoom sequence through nextMapView yields isMapView(last zoom)', () => {
    fc.assert(
      fc.property(fc.array(zoomArb, { minLength: 1 }), (zooms) => {
        const result = zooms.reduce(nextMapView, false)
        expect(result).toBe(zooms[zooms.length - 1] >= UI_PANEL_THRESHOLD)
        expect(result).toBe(isMapView(zooms[zooms.length - 1]))
      }),
    )
  })

  it('MapLibreContainer context mapView matches the last emitted zoom', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(zoomArb, { minLength: 1, maxLength: 30 }), async (zooms) => {
        resetMaplibreMock()
        let mapView: boolean | undefined
        function Consumer() {
          const value = useMapContext()
          useEffect(() => {
            mapView = value.mapView
          })
          return null
        }
        const { unmount } = render(
          createElement(
            MapLibreContainer,
            { styleUrl: 'x', initialCenter: [0, 0], initialZoom: 1 },
            createElement(Consumer),
          ),
        )
        await waitFor(() => expect(MockMap.instances).toHaveLength(1))
        const map = MockMap.instances[0]
        act(() => map.emit('load'))
        for (const zoom of zooms) act(() => map.emitZoom(zoom))
        const expected = zooms[zooms.length - 1] >= UI_PANEL_THRESHOLD
        unmount()
        expect(mapView).toBe(expected)
      }),
      { numRuns: 50 },
    )
    // 50 React mounts can exceed the 5 s default when the whole suite runs in parallel.
  }, 30_000)
})
