import type { LayerSpecification, StyleSpecification } from 'maplibre-gl'
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import {
  CITY_LARGE_MIN_ZOOM,
  CITY_MAJOR_MIN_ZOOM,
  CONTINENT_LABEL_MAX_ZOOM,
  CONTINENT_LABEL_MIN_ZOOM,
  COUNTRY_LABEL_MIN_ZOOM,
  DETAIL_LABEL_MIN_ZOOM,
  MAP_MAX_ZOOM,
  MAP_MIN_ZOOM,
} from '../config/mapConstants'
import {
  buildMapStyle,
  CITY_CAPITAL_LAYER_ID,
  CITY_LARGE_LAYER_ID,
  CITY_LAYER_ID,
  CITY_MAJOR_LAYER_ID,
  CONTINENT_LABEL_LAYER_ID,
} from './buildMapStyle'

const isVisible = (l: LayerSpecification, z: number) =>
  (l.minzoom ?? 0) <= z && z < (l.maxzoom ?? Infinity)

const zoomPair = fc
  .record({
    minzoom: fc.option(fc.double({ min: 0, max: 18, noNaN: true }), { nil: undefined }),
    maxzoom: fc.option(
      fc.oneof(fc.constantFrom(6, 8, 9, 11, 14), fc.double({ min: 0.001, max: 24, noNaN: true })),
      { nil: undefined },
    ),
  })
  .map(({ minzoom, maxzoom }) => ({
    ...(minzoom !== undefined && { minzoom }),
    ...(maxzoom !== undefined && maxzoom > (minzoom ?? 0) && { maxzoom }),
  }))

const genericLayers = fc.array(fc.tuple(fc.boolean(), zoomPair), { maxLength: 25 }).map((specs) =>
  specs.map(([isSymbol, zooms], i) =>
    (isSymbol
      ? { id: `sym-${i}`, type: 'symbol', source: 'src', ...zooms }
      : { id: `fill-${i}`, type: 'fill', source: 'src', ...zooms }) as LayerSpecification,
  ),
)

// The base style's label layers that the hierarchy gives their own bands.
const hierarchyIds = [...Object.keys(COUNTRY_LABEL_MIN_ZOOM), CITY_LAYER_ID, CITY_CAPITAL_LAYER_ID]
const hierarchyLayers = fc.subarray(hierarchyIds).chain((ids) =>
  fc.tuple(...ids.map(() => zoomPair)).map((zooms) =>
    ids.map((id, i) => ({ id, type: 'symbol', source: 'src', ...zooms[i] }) as LayerSpecification),
  ),
)

const zoomArb = fc.oneof(
  fc.double({ min: 0, max: MAP_MAX_ZOOM, noNaN: true }),
  fc.constantFrom(MAP_MIN_ZOOM, 2.999, 3, 4.999, 5, 5.999, 6, 6.999, 7),
)

// Start zoom of each hierarchy layer in the output.
const bandStart: Record<string, number> = {
  ...COUNTRY_LABEL_MIN_ZOOM,
  [CITY_CAPITAL_LAYER_ID]: CITY_MAJOR_MIN_ZOOM,
  [CITY_MAJOR_LAYER_ID]: CITY_MAJOR_MIN_ZOOM,
  [CITY_LARGE_LAYER_ID]: CITY_LARGE_MIN_ZOOM,
  [CITY_LAYER_ID]: DETAIL_LABEL_MIN_ZOOM,
}

// Feature: world-map-foundation, Property 7: Label zoom bands
// Validates: Requirements 6 AC-7, 6 AC-8, 6 AC-9, 6 AC-10
describe('Property 7: label zoom bands', () => {
  it('follows the label hierarchy and keeps every base symbol layer reachable', () => {
    fc.assert(
      fc.property(genericLayers, hierarchyLayers, fc.array(zoomArb, { minLength: 1, maxLength: 10 }), (generic, hierarchy, zooms) => {
        const base: StyleSpecification = { version: 8, sources: {}, layers: [...generic, ...hierarchy] }
        const out = buildMapStyle(base)
        const symbols = out.layers.filter((l) => l.type === 'symbol')
        const genericIds = new Set(generic.filter((l) => l.type === 'symbol').map((l) => l.id))

        for (const z of zooms) {
          const visible = symbols.filter((l) => isVisible(l, z)).map((l) => l.id)
          // Continent names only in [1, 5).
          expect(visible.includes(CONTINENT_LABEL_LAYER_ID)).toBe(z >= CONTINENT_LABEL_MIN_ZOOM && z < CONTINENT_LABEL_MAX_ZOOM)
          // Ordinary detailed labels never before zoom 7.
          if (z < DETAIL_LABEL_MIN_ZOOM) expect(visible.filter((id) => genericIds.has(id))).toEqual([])
          // Hierarchy layers never before their band.
          for (const id of visible.filter((v) => v in bandStart)) expect(z).toBeGreaterThanOrEqual(bandStart[id])
          if (z < CONTINENT_LABEL_MIN_ZOOM) expect(visible).toEqual([])
        }

        for (const l of symbols.filter((s) => genericIds.has(s.id))) {
          expect(isVisible(l, Math.max(l.minzoom ?? 0, DETAIL_LABEL_MIN_ZOOM))).toBe(true)
        }
        for (const l of symbols.filter((s) => s.id in bandStart)) {
          expect(l.minzoom).toBe(bandStart[l.id])
          expect(isVisible(l, l.minzoom ?? 0)).toBe(true)
        }
      }),
      { numRuns: 200 },
    )
  })
})