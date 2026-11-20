import { MAP_MIN_ZOOM, UI_PANEL_THRESHOLD } from '../config/mapConstants'

/** Startup zoom on desktop-sized viewports (unchanged from the original design). */
export const DESKTOP_INITIAL_ZOOM = 1.5

/** Viewport at or above this size keeps the desktop zoom exactly. */
const DESKTOP_MIN_WIDTH = 768
const DESKTOP_MIN_HEIGHT = 480

/** The globe may fill at most this share of the smaller viewport side. */
const MAX_GLOBE_FRACTION = 0.84

// MapLibre geometry: 512 px tiles, default vertical field of view 36.87 degrees,
// so the camera sits 1.5 viewport heights from the view centre.
const TILE_SIZE = 512
const CAMERA_DISTANCE_IN_HEIGHTS = 1.5

/**
 * Approximate on-screen diameter in CSS px of the MapLibre globe at `zoom`,
 * for a view centred on `centerLat`.
 */
export function globeScreenDiameter(zoom: number, height: number, centerLat = 30): number {
  const radius = (TILE_SIZE * 2 ** zoom) / (2 * Math.PI) / Math.cos((centerLat * Math.PI) / 180)
  const cameraToCenter = CAMERA_DISTANCE_IN_HEIGHTS * height
  const cameraToGlobeCentre = cameraToCenter + radius
  return (2 * cameraToCenter * radius) / Math.sqrt(cameraToGlobeCentre ** 2 - radius ** 2)
}

/**
 * Startup zoom for the globe. Desktop-sized viewports (>= 768 x 480) get exactly 1.5.
 * Smaller viewports get the largest zoom at which the globe fills at most 84 % of the
 * smaller viewport side, never below MAP_MIN_ZOOM and never above the desktop zoom.
 * The result is always below UI_PANEL_THRESHOLD, so the app starts in Main_Menu state.
 */
export function initialGlobeZoom(width: number, height: number, centerLat = 30): number {
  if (!(width > 0) || !(height > 0)) return DESKTOP_INITIAL_ZOOM
  if (width >= DESKTOP_MIN_WIDTH && height >= DESKTOP_MIN_HEIGHT) return DESKTOP_INITIAL_ZOOM

  const limit = Math.min(width, height) * MAX_GLOBE_FRACTION
  let low = MAP_MIN_ZOOM
  let high = Math.min(DESKTOP_INITIAL_ZOOM, UI_PANEL_THRESHOLD - 0.5)
  if (globeScreenDiameter(low, height, centerLat) >= limit) return low
  if (globeScreenDiameter(high, height, centerLat) <= limit) return high
  for (let i = 0; i < 30; i += 1) {
    const mid = (low + high) / 2
    if (globeScreenDiameter(mid, height, centerLat) <= limit) low = mid
    else high = mid
  }
  return Math.round(low * 100) / 100
}
