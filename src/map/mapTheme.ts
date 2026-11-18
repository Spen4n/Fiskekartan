import type {
  ExpressionSpecification, FillLayerSpecification, LayerSpecification, StyleSpecification,
} from 'maplibre-gl'
import { MAP_COLOR_TRANSITION_START as COLOR, TERRAIN_TEXTURE_MIN_ZOOM as TEXTURE } from '../config/mapConstants'

import { OPEN_TERRAIN_FILTER, OPEN_TERRAIN_PATTERN } from './terrainMaterials'

export type MapTheme = 'base' | 'archipelago'

// Ease the detail palette in over one zoom level from MAP_COLOR_TRANSITION_START.
function detailColor(base: string, detail: string): ExpressionSpecification {
  return ['interpolate', ['linear'], ['zoom'], COLOR, base, COLOR + 1, detail]
}

const roadColors: Record<string, string> = {
  motorway: '#dcad65', motorway_link: '#dcad65', trunk_primary: '#e2be82',
  secondary_tertiary: '#e6d1a3', minor: '#eae0bc', street: '#eae0bc',
  link: '#eae0bc', service_track: '#eae0bc', path_pedestrian: '#cdbb92',
}

function materialLayer(
  template: FillLayerSpecification, id: string, pattern: string | ExpressionSpecification,
  opacity: number, filter = template.filter,
): FillLayerSpecification {
  return {
    id, type: 'fill', source: template.source, 'source-layer': template['source-layer'],
    minzoom: Math.max(TEXTURE, template.minzoom ?? 0), filter,
    paint: {
      'fill-pattern': pattern,
      'fill-opacity': ['interpolate', ['linear'], ['zoom'], TEXTURE, 0, TEXTURE + 1, opacity * 0.58, 14, opacity],
    },
  }
}

function themedLayers(layer: LayerSpecification): LayerSpecification[] {
  if (layer.type === 'background' && layer.id === 'background') {
    const color = layer.paint?.['background-color']
    if (typeof color === 'string') {
      return [{ ...layer, paint: { ...layer.paint, 'background-color': detailColor(color, '#a7a27c') } }, {
        id: 'relief-neutral-ground', type: 'background', minzoom: TEXTURE,
        paint: {
          'background-pattern': 'relief:neutral-ground',
          'background-opacity': ['interpolate', ['linear'], ['zoom'], TEXTURE, 0, 13, 0.75],
        },
      }]
    }
  }
  if (layer.type === 'fill') {
    switch (layer.id) {
      case 'park':
        return [{ ...layer, paint: { ...layer.paint,
          'fill-opacity': ['interpolate', ['linear'], ['zoom'], COLOR, 0.6, COLOR + 1, 0.22],
        } }]
      case 'landcover_wood':
        return [layer, materialLayer(layer, 'relief-forest',
          ['step', ['zoom'], 'relief:grove', 16, 'relief:crowns'], 0.95)]
      case 'landcover_grass':
        return [layer, materialLayer(layer, 'relief-open-ground',
          OPEN_TERRAIN_PATTERN, 0.97, OPEN_TERRAIN_FILTER)]
      case 'landcover_sand':
        return [layer, materialLayer(layer, 'relief-sand', 'relief:sandland', 0.94)]
      case 'water': {
        const color = layer.paint?.['fill-color']
        if (typeof color !== 'string') return [layer]
        return [{
          ...layer, paint: { ...layer.paint, 'fill-color': detailColor(color, '#104759'),
            'fill-outline-color': detailColor(color, '#50988f') },
        }, materialLayer(layer, 'relief-water-surface', 'relief:water', 0.52)]
      }
      case 'building':
        return [{ ...layer, paint: { ...layer.paint, 'fill-color': '#dac5a0', 'fill-outline-color': '#796d54' } }]
    }
  }
  if (layer.type === 'fill-extrusion' && layer.id === 'building-3d') {
    return [{ ...layer, paint: {
      ...layer.paint, 'fill-extrusion-opacity': 0.98,
      'fill-extrusion-color': ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 5],
        0, '#dabe93', 12, '#e2caa8', 35, '#d2cec0'],
    } }]
  }
  if (layer.type === 'line' && layer.paint) {
    const group = /^(road|bridge|tunnel)_(.+)$/.exec(layer.id)
    const target = group ? roadColors[group[2]] : layer.id.startsWith('waterway_') ? '#287888' : undefined
    const color = layer.paint['line-color']
    if (target && typeof color === 'string') {
      return [{ ...layer, paint: { ...layer.paint, 'line-color': detailColor(color, target) } }]
    }
    // The base motorway has an existing zoom ramp ending at 6. Extend it rather than nesting zoom expressions.
    if (target && layer.id === 'road_motorway' && Array.isArray(color) && color[0] === 'interpolate') {
      const ramp = [...color, COLOR, color[color.length - 1], COLOR + 1, target] as ExpressionSpecification
      return [{ ...layer, paint: { ...layer.paint, 'line-color': ramp } }]
    }
  }
  return [layer]
}

/** Basemap only. The caller owns the camera and all application overlays. */
export function applyMapTheme(style: StyleSpecification, theme: MapTheme, atlasUrl: string): StyleSpecification {
  if (theme === 'base') return style
  const sprites = typeof style.sprite === 'string' ? [{ id: 'default', url: style.sprite }] : style.sprite ?? []
  return {
    ...style, sprite: [...sprites, { id: 'relief', url: atlasUrl }],
    layers: style.layers.flatMap(themedLayers),
  }
}
