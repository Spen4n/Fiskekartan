/// <reference types="node" />
import { readFileSync } from 'node:fs'
import type { LayerSpecification, StyleSpecification } from 'maplibre-gl'
import { describe, expect, it } from 'vitest'
import { CONTINENT_LABEL_MIN_ZOOM, DETAIL_LABEL_MIN_ZOOM } from '../config/mapConstants'
import {
  buildMapStyle,
  CONTINENT_LABEL_LAYER_ID,
  CONTINENT_LABEL_SOURCE_ID,
} from './buildMapStyle'

const symbol = (id: string, extra: Record<string, unknown> = {}) =>
  ({ id, type: 'symbol', source: 'openmaptiles', 'source-layer': 'place', ...extra }) as LayerSpecification

const fixture = (): StyleSpecification => ({
  version: 8,
  sources: { openmaptiles: { type: 'vector', url: 'https://example.test/tiles' } },
  layers: [
    { id: 'background', type: 'background', paint: { 'background-color': '#1a2e1a' } },
    { id: 'water', type: 'fill', source: 'openmaptiles', 'source-layer': 'water', paint: { 'fill-color': '#0a2a3a' } },
    symbol('label_country_1', { maxzoom: 9 }),
    symbol('label_state', { minzoom: 5, maxzoom: 8 }),
    symbol('label_city', { minzoom: 3 }),
    symbol('highway-name-major', { minzoom: 12.2 }),
    symbol('poi_r20', { minzoom: 17 }),
    symbol('water_name_point_label'),
    symbol('label_far', { minzoom: 2, maxzoom: 14 }),
  ],
})

const symbols = (style: StyleSpecification) =>
  style.layers.filter((l) => l.type === 'symbol' && l.id !== CONTINENT_LABEL_LAYER_ID)

function expectInvariants(base: StyleSpecification) {
  const out = buildMapStyle(base)
  const baseById = new Map(base.layers.map((l) => [l.id, l]))
  for (const layer of symbols(out)) {
    const orig = baseById.get(layer.id)!
    expect(layer.minzoom).toBeGreaterThanOrEqual(DETAIL_LABEL_MIN_ZOOM)
    if (orig.maxzoom !== undefined && orig.maxzoom <= DETAIL_LABEL_MIN_ZOOM) {
      expect(layer.maxzoom).toBeUndefined()
    } else {
      expect(layer.maxzoom).toBe(orig.maxzoom)
    }
  }
  return out
}

describe('buildMapStyle', () => {
  it('raises every base symbol layer minzoom to at least 11', () => {
    const out = expectInvariants(fixture())
    expect(symbols(out)).toHaveLength(7)
  })

  it('keeps minzoom values already above 11', () => {
    const out = buildMapStyle(fixture())
    const byId = new Map(out.layers.map((l) => [l.id, l]))
    expect(byId.get('highway-name-major')?.minzoom).toBe(12.2)
    expect(byId.get('poi_r20')?.minzoom).toBe(17)
    expect(byId.get('label_city')?.minzoom).toBe(11)
    expect(byId.get('water_name_point_label')?.minzoom).toBe(11)
  })

  it('removes maxzoom 8 and 9 but keeps maxzoom above 11', () => {
    const byId = new Map(buildMapStyle(fixture()).layers.map((l) => [l.id, l]))
    expect(byId.get('label_country_1')?.maxzoom).toBeUndefined()
    expect(byId.get('label_state')?.maxzoom).toBeUndefined()
    expect(byId.get('label_far')?.maxzoom).toBe(14)
  })

  it('leaves non-symbol layers unchanged', () => {
    const base = fixture()
    const out = buildMapStyle(base)
    for (const layer of base.layers.filter((l) => l.type !== 'symbol')) {
      expect(out.layers.find((l) => l.id === layer.id)).toEqual(layer)
    }
  })

  it('does not mutate its input', () => {
    const base = fixture()
    const snapshot = structuredClone(base)
    buildMapStyle(base)
    expect(base).toEqual(snapshot)
  })

  it('adds a continent source with seven English point features in order', () => {
    const source = buildMapStyle(fixture()).sources[CONTINENT_LABEL_SOURCE_ID]
    expect(source.type).toBe('geojson')
    const data = (
      source as unknown as {
        data: { features: { geometry: { type: string }; properties?: { name?: string } }[] }
      }
    ).data
    expect(data.features).toHaveLength(7)
    expect(data.features.every((f) => f.geometry.type === 'Point')).toBe(true)
    expect(data.features.map((f) => f.properties?.name)).toEqual([
      'Europe', 'Asia', 'Africa', 'North America', 'South America', 'Oceania', 'Antarctica',
    ])
  })

  it('adds a continent label layer limited to the continent band', () => {
    const layers = buildMapStyle(fixture()).layers
    const layer = layers.find((l) => l.id === CONTINENT_LABEL_LAYER_ID)
    expect(layer).toBeDefined()
    if (!layer || layer.type !== 'symbol') throw new Error('continent layer must be a symbol layer')
    expect(layer.source).toBe(CONTINENT_LABEL_SOURCE_ID)
    expect(layer.minzoom).toBe(CONTINENT_LABEL_MIN_ZOOM)
    expect(layer.maxzoom).toBe(DETAIL_LABEL_MIN_ZOOM)
    expect(layer.layout?.['text-font']).toEqual(['Noto Sans Regular'])
    const opacity = layer.paint?.['text-opacity'] as unknown[]
    expect(opacity.slice(0, 3)).toEqual(['interpolate', ['linear'], ['zoom']])
    expect(opacity.slice(3)).toEqual([10, 0.6, 11, 0])
  })

  it('satisfies the invariants for the real Liberty-based style', () => {
    const real = JSON.parse(
      readFileSync(`${process.cwd()}/public/map-styles/fiskekartan.json`, 'utf8'),
    ) as StyleSpecification
    const out = expectInvariants(real)
    expect(symbols(out)).toHaveLength(25)
  })
})
