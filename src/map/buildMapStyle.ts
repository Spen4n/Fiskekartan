import type {
  ExpressionSpecification,
  FilterSpecification,
  GeoJSONSourceSpecification,
  LayerSpecification,
  StyleSpecification,
  SymbolLayerSpecification,
} from 'maplibre-gl'
import {
  CITY_LARGE_MAX_RANK,
  CITY_LARGE_MIN_ZOOM,
  CITY_MAJOR_MAX_RANK,
  CITY_MAJOR_MIN_ZOOM,
  CONTINENT_LABEL_MAX_ZOOM,
  CONTINENT_LABEL_MIN_ZOOM,
  CONTINENT_PRESETS,
  COUNTRY_LABEL_FADE_END,
  COUNTRY_LABEL_FADE_START,
  COUNTRY_LABEL_MIN_ZOOM,
  DETAIL_LABEL_MIN_ZOOM,
  LABEL_FADE_SPAN,
} from '../config/mapConstants'

export const CONTINENT_LABEL_SOURCE_ID = 'continent-labels'
export const CONTINENT_LABEL_LAYER_ID = 'continent-label'

// Base style layer ids that get their own zoom bands in the label hierarchy.
export const CITY_CAPITAL_LAYER_ID = 'label_city_capital'
export const CITY_LAYER_ID = 'label_city'
export const CITY_MAJOR_LAYER_ID = 'label_city_major'
export const CITY_LARGE_LAYER_ID = 'label_city_large'

export interface ContinentLabelProperties {
  name: string
  /** 0-1 visibility factor near the globe edge (see continentLabelLimbFade). */
  vis: number
}

/** GeoJSON data with one Point per continent preset (English name). */
export function buildContinentLabelData(visibility?: Readonly<Record<string, number>>) {
  return {
    type: 'FeatureCollection' as const,
    features: CONTINENT_PRESETS.map((preset) => ({
      type: 'Feature' as const,
      properties: { name: preset.label, vis: visibility?.[preset.label] ?? 1 } satisfies ContinentLabelProperties,
      geometry: {
        type: 'Point' as const,
        coordinates: [...(preset.labelAnchor ?? preset.center)],
      },
    })),
  }
}

export function buildContinentLabelSource(): GeoJSONSourceSpecification {
  return { type: 'geojson', data: buildContinentLabelData() }
}

export function buildContinentLabelLayer(): SymbolLayerSpecification {
  return {
    id: CONTINENT_LABEL_LAYER_ID,
    type: 'symbol',
    source: CONTINENT_LABEL_SOURCE_ID,
    minzoom: CONTINENT_LABEL_MIN_ZOOM,
    maxzoom: CONTINENT_LABEL_MAX_ZOOM,
    layout: {
      'text-field': ['upcase', ['get', 'name']],
      'text-font': ['Noto Sans Regular'],
      'text-letter-spacing': 0.3,
      'text-size': ['interpolate', ['linear'], ['zoom'], CONTINENT_LABEL_MIN_ZOOM, 11, CONTINENT_LABEL_MAX_ZOOM, 15],
      'text-allow-overlap': false,
    },
    paint: {
      'text-color': '#e8dfc8',
      'text-halo-color': '#0a2a3a',
      'text-halo-width': 1.2,
      'text-halo-blur': 0.8,
      // 0.6 opacity on the globe, fading out while country names fade in.
      // `vis` fades names near the globe edge.
      'text-opacity': [
        'interpolate', ['linear'], ['zoom'],
        COUNTRY_LABEL_FADE_START, ['*', 0.6, ['coalesce', ['get', 'vis'], 1]],
        COUNTRY_LABEL_FADE_END, 0,
      ],
    },
  }
}

const fadeIn = (start: number): ExpressionSpecification =>
  ['interpolate', ['linear'], ['zoom'], start, 0, start + LABEL_FADE_SPAN, 1]

const rank: ExpressionSpecification = ['coalesce', ['get', 'rank'], 99]

function withBand(layer: SymbolLayerSpecification, minzoom: number): SymbolLayerSpecification {
  const next: SymbolLayerSpecification = {
    ...layer,
    minzoom,
    paint: { ...layer.paint, 'text-opacity': fadeIn(minzoom), 'icon-opacity': fadeIn(minzoom) },
  }
  if (next.maxzoom !== undefined && next.maxzoom <= minzoom) delete next.maxzoom
  return next
}

function cityTier(
  layer: SymbolLayerSpecification, id: string, minzoom: number, rankFilter: ExpressionSpecification,
): SymbolLayerSpecification {
  const filter = (layer.filter ? ['all', layer.filter, rankFilter] : rankFilter) as FilterSpecification
  return { ...withBand(layer, minzoom), id, filter, layout: { ...layer.layout, 'symbol-sort-key': rank } }
}

function countryLayer(layer: SymbolLayerSpecification, minzoom: number): SymbolLayerSpecification {
  const next: SymbolLayerSpecification = {
    ...layer,
    minzoom,
    layout: {
      ...layer.layout,
      // One English name per country below the detailed map.
      'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name_en'], ['get', 'name']],
      'symbol-sort-key': ['get', 'rank'],
    },
    paint: {
      ...layer.paint,
      'text-opacity': ['interpolate', ['linear'], ['zoom'], COUNTRY_LABEL_FADE_START, 0, COUNTRY_LABEL_FADE_END, 1],
    },
  }
  delete next.maxzoom
  return next
}

function labelLayers(layer: SymbolLayerSpecification): SymbolLayerSpecification[] {
  const countryMin = COUNTRY_LABEL_MIN_ZOOM[layer.id]
  if (countryMin !== undefined) return [countryLayer(layer, countryMin)]
  if (layer.id === CITY_CAPITAL_LAYER_ID) {
    return [{ ...withBand(layer, CITY_MAJOR_MIN_ZOOM), layout: { ...layer.layout, 'symbol-sort-key': rank } }]
  }
  if (layer.id === CITY_LAYER_ID) {
    return [
      cityTier(layer, CITY_MAJOR_LAYER_ID, CITY_MAJOR_MIN_ZOOM, ['<=', rank, CITY_MAJOR_MAX_RANK]),
      cityTier(layer, CITY_LARGE_LAYER_ID, CITY_LARGE_MIN_ZOOM,
        ['all', ['>', rank, CITY_MAJOR_MAX_RANK], ['<=', rank, CITY_LARGE_MAX_RANK]]),
      cityTier(layer, CITY_LAYER_ID, DETAIL_LABEL_MIN_ZOOM, ['>', rank, CITY_LARGE_MAX_RANK]),
    ]
  }
  return [withBand(layer, Math.max(layer.minzoom ?? 0, DETAIL_LABEL_MIN_ZOOM))]
}

/**
 * Applies the label hierarchy to a base style: continent names on the globe,
 * English country names and city tiers through the projection transition,
 * and the base style's detailed labels fading in from DETAIL_LABEL_MIN_ZOOM.
 * Pure; the input is not mutated.
 */
export function buildMapStyle(base: StyleSpecification): StyleSpecification {
  const clone = structuredClone(base)
  const layers: LayerSpecification[] = (clone.layers ?? []).flatMap<LayerSpecification>((layer) =>
    layer.type === 'symbol' ? labelLayers(layer) : [layer],
  )
  layers.push(buildContinentLabelLayer())
  return {
    ...clone,
    sources: { ...clone.sources, [CONTINENT_LABEL_SOURCE_ID]: buildContinentLabelSource() },
    layers,
  }
}