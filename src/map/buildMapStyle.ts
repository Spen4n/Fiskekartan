import type {
  GeoJSONSourceSpecification,
  LayerSpecification,
  StyleSpecification,
  SymbolLayerSpecification,
} from 'maplibre-gl'
import {
  CONTINENT_LABEL_MIN_ZOOM,
  CONTINENT_PRESETS,
  DETAIL_LABEL_MIN_ZOOM,
} from '../config/mapConstants'

export const CONTINENT_LABEL_SOURCE_ID = 'continent-labels'
export const CONTINENT_LABEL_LAYER_ID = 'continent-label'

/** GeoJSON source with one Point per continent preset (English name). */
export function buildContinentLabelSource(): GeoJSONSourceSpecification {
  return {
    type: 'geojson',
    data: {
      type: 'FeatureCollection',
      features: CONTINENT_PRESETS.map((preset) => ({
        type: 'Feature' as const,
        properties: { name: preset.label },
        geometry: {
          type: 'Point' as const,
          coordinates: [...(preset.labelAnchor ?? preset.center)],
        },
      })),
    },
  }
}

export function buildContinentLabelLayer(): SymbolLayerSpecification {
  return {
    id: CONTINENT_LABEL_LAYER_ID,
    type: 'symbol',
    source: CONTINENT_LABEL_SOURCE_ID,
    minzoom: CONTINENT_LABEL_MIN_ZOOM,
    maxzoom: DETAIL_LABEL_MIN_ZOOM,
    layout: {
      'text-field': ['upcase', ['get', 'name']],
      'text-font': ['Noto Sans Regular'],
      'text-letter-spacing': 0.3,
      'text-size': ['interpolate', ['linear'], ['zoom'], 5, 12, 10, 16],
      'text-allow-overlap': false,
    },
    paint: {
      'text-color': '#e8dfc8',
      'text-halo-color': '#0a2a3a',
      'text-halo-width': 1.2,
      'text-halo-blur': 0.8,
      'text-opacity': ['interpolate', ['linear'], ['zoom'], 10, 0.6, 11, 0],
    },
  }
}

/**
 * Applies the label zoom rules to a base style: detailed symbol layers only
 * show from DETAIL_LABEL_MIN_ZOOM, and a continent label layer covers the
 * zoom range below. Pure; the input is not mutated.
 */
export function buildMapStyle(base: StyleSpecification): StyleSpecification {
  const clone = structuredClone(base)
  const layers: LayerSpecification[] = (clone.layers ?? []).map((layer) => {
    if (layer.type !== 'symbol') return layer
    const next: SymbolLayerSpecification = {
      ...layer,
      minzoom: Math.max(layer.minzoom ?? 0, DETAIL_LABEL_MIN_ZOOM),
    }
    if (next.maxzoom !== undefined && next.maxzoom <= DETAIL_LABEL_MIN_ZOOM) {
      delete next.maxzoom
    }
    return next
  })
  layers.push(buildContinentLabelLayer())
  return {
    ...clone,
    sources: { ...clone.sources, [CONTINENT_LABEL_SOURCE_ID]: buildContinentLabelSource() },
    layers,
  }
}
