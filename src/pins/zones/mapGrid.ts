import type { Map as MapLibreMap } from 'maplibre-gl'

export const ZONE_COUNT = 20
export type MapCorner = [longitude: number, mercatorNorthing: number]
export type MapCell = [MapCorner, MapCorner, MapCorner, MapCorner]

/** Choose the factor pair that makes the screen cells closest to square. */
export function gridDimensions(width: number, height: number) {
  const aspect = width / height
  const columns = [5, 4, 10, 2, 20, 1].reduce((best, n) =>
    Math.abs(Math.log((n * n) / (ZONE_COUNT * aspect))) <
    Math.abs(Math.log((best * best) / (ZONE_COUNT * aspect))) ? n : best, 5)
  return { columns, rows: ZONE_COUNT / columns }
}

export function longitudeNear(lng: number, reference: number): number {
  return lng + 360 * Math.round((reference - lng) / 360)
}

/** Unproject each shared vertex once, including rotated/pitched views. Straight
 * edges in flat Mercator remain straight after this conversion, also at 180°. */
export function viewportCells(map: MapLibreMap): MapCell[] {
  const { clientWidth: w, clientHeight: h } = map.getContainer()
  if (w <= 0 || h <= 0) return []
  const { columns, rows } = gridDimensions(w, h)
  const centre = ((map.getCenter().lng + 180) % 360 + 360) % 360 - 180
  const vertices = Array.from({ length: rows + 1 }, (_, row) =>
    Array.from({ length: columns + 1 }, (_, col): MapCorner => {
      const { lng, lat } = map.unproject([col * w / columns, row * h / rows])
      const phi = Math.max(-89.999999, Math.min(89.999999, lat)) * Math.PI / 180
      return [longitudeNear(lng, centre), Math.asinh(Math.tan(phi)) * 180 / Math.PI]
    }))
  return Array.from({ length: ZONE_COUNT }, (_, i) => {
    const row = Math.floor(i / columns), col = i % columns
    return [vertices[row][col], vertices[row][col + 1], vertices[row + 1][col + 1], vertices[row + 1][col]]
  })
}
