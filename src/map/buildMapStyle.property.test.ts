import type { LayerSpecification, StyleSpecification } from 'maplibre-gl'
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import {
  CONTINENT_LABEL_MIN_ZOOM,
  DETAIL_LABEL_MIN_ZOOM,
  MAP_MAX_ZOOM,
  MAP_MIN_ZOOM,
} from '../config/mapConstants'
import { buildMapStyle, CONTINENT_LABEL_LAYER_ID } from './buildMapStyle'

const isVisible = (l: LayerSpecification, z: number) =>
  (l.minzoom ?? 0) <= z && z < (l.maxzoom ?? Infinity)

const layerArb = fc
  .record({
    isSymbol: fc.boolean(),
    minzoom: fc.option(fc.double({ min: 0, max: 18, noNaN: true }), { nil: undefined }),
    maxzoom: fc.option(
      fc.oneof(fc.constantFrom(8, 9, 11, 12, 14), fc.double({ min: 0.001, max: 24, noNaN: true })),
      { nil: undefined },
    ),
  })
  .map(({ isSymbol, minzoom, maxzoom }) => ({
    isSymbol,
    minzoom,
    // keep maxzoom strictly above minzoom
    maxzoom: maxzoom !== undefined && maxzoom > (minzoom ?? 0) ? maxzoom : undefined,
  }))

const layersArb = fc.array(layerArb, { maxLength: 30 }).map((specs) =>
  specs.map((s, i) => {
    const zooms = {
      ...(s.minzoom !== undefined && { minzoom: s.minzoom }),
      ...(s.maxzoom !== undefined && { maxzoom: s.maxzoom }),
    }
    return (
      s.isSymbol
        ? { id: `sym-${i}`, type: 'symbol', source: 'src', ...zooms }
        : { id: `fill-${i}`, type: 'fill', source: 'src', ...zooms }
    ) as LayerSpecification
  }),
)

const zoomArb = fc.oneof(
  fc.double({ min: MAP_MIN_ZOOM, max: MAP_MAX_ZOOM, noNaN: true }),
  fc.constantFrom(4.999, 5, 10.999, 11),
)

// Feature: world-map-foundation, Property 7: Label zoom bands
// Validates: Requirements 6 AC-7, 6 AC-8, 6 AC-10
describe('Property 7: label zoom bands', () => {
  it('follows the three label bands and keeps every base symbol layer reachable', () => {
    fc.assert(
      fc.property(layersArb, fc.array(zoomArb, { minLength: 1, maxLength: 10 }), (layers, zooms) => {
        const base: StyleSpecification = { version: 8, sources: {}, layers }
        const out = buildMapStyle(base)
        const baseSymbolIds = new Set(layers.filter((l) => l.type === 'symbol').map((l) => l.id))
        const symbolLayers = out.layers.filter((l) => l.type === 'symbol')

        for (const z of zooms) {
          const visible = symbolLayers.filter((l) => isVisible(l, z)).map((l) => l.id)
          if (z < CONTINENT_LABEL_MIN_ZOOM) {
            expect(visible).toEqual([])
          } else if (z < DETAIL_LABEL_MIN_ZOOM) {
            expect(visible).toEqual([CONTINENT_LABEL_LAYER_ID])
          } else {
            expect(visible).not.toContain(CONTINENT_LABEL_LAYER_ID)
          }
        }

        for (const l of symbolLayers.filter((s) => baseSymbolIds.has(s.id))) {
          expect(isVisible(l, Math.max(l.minzoom ?? 0, DETAIL_LABEL_MIN_ZOOM))).toBe(true)
        }
      }),
      { numRuns: 200 },
    )
  })
})
