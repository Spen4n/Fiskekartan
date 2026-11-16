import { UI_PANEL_THRESHOLD } from '../config/mapConstants'

/** True when the zoom is at or above the Map_View threshold. */
export function isMapView(zoom: number): boolean {
  return zoom >= UI_PANEL_THRESHOLD
}

/** Next mapView value for a zoom; returns `current` unchanged when the comparison has not flipped. */
export function nextMapView(current: boolean, zoom: number): boolean {
  const next = isMapView(zoom)
  return next === current ? current : next
}
