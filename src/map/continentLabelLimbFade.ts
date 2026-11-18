import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl'
import {
  CONTINENT_LABEL_LIMB_FADE_END,
  CONTINENT_LABEL_LIMB_FADE_START,
  CONTINENT_PRESETS,
} from '../config/mapConstants'
import { buildContinentLabelData, CONTINENT_LABEL_SOURCE_ID } from './buildMapStyle'

const RAD = Math.PI / 180

/** Great-circle distance in degrees between two [lng, lat] points. */
export function angularDistance(a: readonly [number, number], b: readonly [number, number]): number {
  const cos =
    Math.sin(a[1] * RAD) * Math.sin(b[1] * RAD) +
    Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.cos((b[0] - a[0]) * RAD)
  return Math.acos(Math.min(1, Math.max(-1, cos))) / RAD
}

/** 1 near the view centre, 0 at and beyond the globe edge band, linear in between. */
export function limbVisibility(center: readonly [number, number], anchor: readonly [number, number]): number {
  const d = angularDistance(center, anchor)
  const span = CONTINENT_LABEL_LIMB_FADE_END - CONTINENT_LABEL_LIMB_FADE_START
  return Math.min(1, Math.max(0, (CONTINENT_LABEL_LIMB_FADE_END - d) / span))
}

export function continentVisibility(center: readonly [number, number]): Record<string, number> {
  const vis: Record<string, number> = {}
  for (const preset of CONTINENT_PRESETS) {
    vis[preset.label] = limbVisibility(center, preset.labelAnchor ?? preset.center)
  }
  return vis
}

/**
 * Keeps continent names on the visible side of the globe by updating each
 * label's `vis` property as the camera moves (at most once per frame).
 * Returns a function that removes the listeners.
 */
export function attachContinentLabelLimbFade(map: MapLibreMap): () => void {
  let frame: number | null = null
  const update = () => {
    frame = null
    const source = map.getSource(CONTINENT_LABEL_SOURCE_ID) as GeoJSONSource | undefined
    if (!source) return
    const { lng, lat } = map.getCenter()
    source.setData(buildContinentLabelData(continentVisibility([lng, lat])))
  }
  const schedule = () => {
    if (frame === null) frame = requestAnimationFrame(update)
  }
  map.on('move', schedule)
  map.on('styledata', schedule)
  return () => {
    map.off('move', schedule)
    map.off('styledata', schedule)
    if (frame !== null) cancelAnimationFrame(frame)
  }
}