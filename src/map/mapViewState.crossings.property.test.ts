import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import { MAP_MAX_ZOOM, MAP_MIN_ZOOM, UI_PANEL_THRESHOLD } from '../config/mapConstants'
import { isMapView, nextMapView } from './mapViewState'

const aboveZoom = fc.oneof(
  fc.constant(UI_PANEL_THRESHOLD),
  fc.double({ min: UI_PANEL_THRESHOLD, max: MAP_MAX_ZOOM, noNaN: true }),
)
const belowZoom = fc.oneof(
  fc.constant(UI_PANEL_THRESHOLD - Number.EPSILON * 4),
  fc.double({ min: MAP_MIN_ZOOM, max: UI_PANEL_THRESHOLD, maxExcluded: true, noNaN: true }),
)

// Alternating-prone sequences of zooms above/below the threshold.
const crossingSequence = fc
  .array(fc.boolean(), { minLength: 2, maxLength: 40 })
  .chain((flags) =>
    fc.tuple(...flags.map((above) => (above ? aboveZoom : belowZoom))),
  )

describe('mapViewState threshold crossings', () => {
  // Feature: world-map-foundation, Property 2: Panel transition is strictly reversible
  // Validates: Requirements 5 AC-4, 5 AC-6
  it('stays correct after every event, with no flip dropped or doubled', () => {
    fc.assert(
      fc.property(crossingSequence, (zooms) => {
        let state = false
        let flips = 0
        let expectedFlips = 0
        let prev = false
        for (const z of zooms) {
          const next = nextMapView(state, z)
          expect(next).toBe(isMapView(z))
          if (next !== state) flips++
          // idempotence: same zoom again changes nothing
          expect(nextMapView(next, z)).toBe(next)
          if (isMapView(z) !== prev) expectedFlips++
          prev = isMapView(z)
          state = next
        }
        expect(flips).toBe(expectedFlips)
        expect(state).toBe(isMapView(zooms[zooms.length - 1]))
      }),
    )
  })
})
