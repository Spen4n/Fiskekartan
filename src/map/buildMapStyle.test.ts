/// <reference types="node" />
import { readFileSync } from 'node:fs'
import type { LayerSpecification, StyleSpecification, SymbolLayerSpecification } from 'maplibre-gl'
import { describe, expect, it } from 'vitest'
import {
  CITY_LARGE_MIN_ZOOM,
  CITY_MAJOR_MIN_ZOOM,
  CONTINENT_LABEL_MAX_ZOOM,
  CONTINENT_LABEL_MIN_ZOOM,
  DETAIL_LABEL_MIN_ZOOM,
} from '../config/mapConstants'
import {
  buildMapStyle,
  CITY_LARGE_LAYER_ID,
  CITY_MAJOR_LAYER_ID,
  CONTINENT_LABEL_LAYER_ID,
  CONTINENT_LABEL_SOURCE_ID,
} from './buildMapStyle'

const symbol = (id: string, extra: Record<string, unknown> = {}) =>
  ({ id, type: 'symbol', source: 'openmaptiles', 'source-layer': 'place', ...extra }) as LayerSpecification

const cityFilter = ['==', ['get', 'class'], 'city']

const fixture = (): StyleSpecification => ({
  version: 8,
  sources: { openmaptiles: { type: 'vector', url: 'https://example.test/tiles' } },
  layers: [
    { id: 'background', type: 'background', paint: { 'background-color': '#1a2e1a' } },
    { id: 'water', type: 'fill', source: 'openmaptiles', 'source-layer': 'water', paint: { 'fill-color': '#0a2a3a' } },
    symbol('label_country_1', { maxzoom: 9 }),
    symbol('label_country_2', { maxzoom: 9 }),
    symbol('label_country_3', { minzoom: 2, maxzoom: 9 }),
    symbol('label_state', { minzoom: 5, maxzoom: 8 }),
    symbol('label_city', { minzoom: 3, filter: cityFilter }),
    symbol('label_city_capital', { minzoom: 3 }),
    symbol('highway-name-major', { minzoom: 12.2 }),
    symbol('poi_r20', { minzoom: 17 }),
    symbol('water_name_point_label'),
    symbol('label_far', { minzoom: 2, maxzoom: 6 }),
  ],
})

const byId = (style: StyleSpecification) =>
  new Map(style.layers.map((l) => [l.id, l as SymbolLayerSpecification]))

const fade = (layer: SymbolLayerSpecification | undefined, key: 'text-opacity' | 'icon-opacity') =>
  layer?.paint?.[key] as unknown[]

describe('buildMapStyle label hierarchy', () => {
  it('starts English country names by rank inside the 3-5 crossfade and keeps them visible after', () => {
    const out = byId(buildMapStyle(fixture()))
    for (const [id, min] of [['label_country_1', 3], ['label_country_2', 4], ['label_country_3', 5]] as const) {
      const layer = out.get(id)!
      expect(layer.minzoom).toBe(min)
      expect(layer.maxzoom).toBeUndefined()
      expect(layer.layout?.['text-field']).toEqual(['coalesce', ['get', 'name:en'], ['get', 'name_en'], ['get', 'name']])
      expect(layer.layout?.['symbol-sort-key']).toEqual(['get', 'rank'])
      expect(fade(layer, 'text-opacity')).toEqual(['interpolate', ['linear'], ['zoom'], 3, 0, 5, 1])
    }
  })

  it('splits cities into a zoom 5 tier, a zoom 6 tier and the remaining cities from zoom 7', () => {
    const out = byId(buildMapStyle(fixture()))
    const major = out.get(CITY_MAJOR_LAYER_ID)!
    const large = out.get(CITY_LARGE_LAYER_ID)!
    const rest = out.get('label_city')!
    expect([major.minzoom, large.minzoom, rest.minzoom]).toEqual([CITY_MAJOR_MIN_ZOOM, CITY_LARGE_MIN_ZOOM, DETAIL_LABEL_MIN_ZOOM])
    const rank = ['coalesce', ['get', 'rank'], 99]
    expect(major.filter).toEqual(['all', cityFilter, ['<=', rank, 3]])
    expect(large.filter).toEqual(['all', cityFilter, ['all', ['>', rank, 3], ['<=', rank, 6]]])
    expect(rest.filter).toEqual(['all', cityFilter, ['>', rank, 6]])
    expect(fade(major, 'text-opacity')).toEqual(['interpolate', ['linear'], ['zoom'], 5, 0, 5.5, 1])
    expect(fade(large, 'icon-opacity')).toEqual(['interpolate', ['linear'], ['zoom'], 6, 0, 6.5, 1])
    expect(out.get('label_city_capital')?.minzoom).toBe(CITY_MAJOR_MIN_ZOOM)
  })

  it('fades other symbol layers in from max(original minzoom, 7) over half a zoom level', () => {
    const out = byId(buildMapStyle(fixture()))
    expect(out.get('water_name_point_label')?.minzoom).toBe(7)
    expect(fade(out.get('water_name_point_label'), 'text-opacity')).toEqual(['interpolate', ['linear'], ['zoom'], 7, 0, 7.5, 1])
    expect(out.get('highway-name-major')?.minzoom).toBe(12.2)
    expect(out.get('poi_r20')?.minzoom).toBe(17)
    expect(out.get('label_state')).toMatchObject({ minzoom: 7, maxzoom: 8 })
    // A maxzoom at or below the new start would hide the layer forever.
    expect(out.get('label_far')?.maxzoom).toBeUndefined()
  })

  it('leaves non-symbol layers unchanged and does not mutate its input', () => {
    const base = fixture()
    const snapshot = structuredClone(base)
    const out = buildMapStyle(base)
    expect(base).toEqual(snapshot)
    for (const layer of base.layers.filter((l) => l.type !== 'symbol')) {
      expect(out.layers.find((l) => l.id === layer.id)).toEqual(layer)
    }
  })

  it('adds a continent source with seven English point features and a visibility factor', () => {
    const source = buildMapStyle(fixture()).sources[CONTINENT_LABEL_SOURCE_ID]
    expect(source.type).toBe('geojson')
    const data = (
      source as unknown as { data: { features: { geometry: { type: string }; properties: { name: string; vis: number } }[] } }
    ).data
    expect(data.features.map((f) => f.properties.name)).toEqual([
      'Europe', 'Asia', 'Africa', 'North America', 'South America', 'Oceania', 'Antarctica',
    ])
    expect(data.features.every((f) => f.geometry.type === 'Point' && f.properties.vis === 1)).toBe(true)
  })

  it('shows continent names from zoom 1 and fades them out between 3 and 5', () => {
    const layer = byId(buildMapStyle(fixture())).get(CONTINENT_LABEL_LAYER_ID)!
    expect(layer.source).toBe(CONTINENT_LABEL_SOURCE_ID)
    expect([layer.minzoom, layer.maxzoom]).toEqual([CONTINENT_LABEL_MIN_ZOOM, CONTINENT_LABEL_MAX_ZOOM])
    expect(layer.layout?.['text-font']).toEqual(['Noto Sans Regular'])
    expect(fade(layer, 'text-opacity')).toEqual([
      'interpolate', ['linear'], ['zoom'], 3, ['*', 0.6, ['coalesce', ['get', 'vis'], 1]], 5, 0,
    ])
  })

  it('handles the real Liberty-based style', () => {
    const real = JSON.parse(
      readFileSync(`${process.cwd()}/public/map-styles/fiskekartan.json`, 'utf8'),
    ) as StyleSpecification
    const out = buildMapStyle(real)
    const symbols = out.layers.filter((l) => l.type === 'symbol')
    // 25 base symbol layers, label_city split into three, plus the continent layer.
    expect(symbols).toHaveLength(25 + 2 + 1)
    const early = new Set(['label_country_1', 'label_country_2', 'label_country_3', 'label_city_capital', CITY_MAJOR_LAYER_ID, CITY_LARGE_LAYER_ID, CONTINENT_LABEL_LAYER_ID])
    for (const layer of symbols.filter((l) => !early.has(l.id))) {
      expect(layer.minzoom).toBeGreaterThanOrEqual(DETAIL_LABEL_MIN_ZOOM)
    }
  })
})