// Zoom constants for the World Map Foundation. Tune them here only.

// Minimum zoom: low enough that the full globe fits in the viewport.
// Independent of PROJECTION_TRANSITION_START: the user can zoom out further
// than the projection transition to see the whole planet.
export const MAP_MIN_ZOOM = 1;

// Maximum zoom: street-level detail.
export const MAP_MAX_ZOOM = 18;

// UI panel transition: the Sidebar and right panels slide out when zoom
// reaches this value, while the globe still looks clearly spherical.
export const UI_PANEL_THRESHOLD = 5;

// Projection transition: the zoom range over which MapLibre blends
// vertical-perspective (globe) to mercator (flat map). Kept close to
// MapLibre's 10-12 default to avoid label collision artefacts
// (github.com/maplibre/maplibre-gl-js/issues/6542).
export const PROJECTION_TRANSITION_START = 9;
export const PROJECTION_TRANSITION_END = 11;

// Label zoom bands: no labels below CONTINENT_LABEL_MIN_ZOOM, continent names
// from there up to (not including) DETAIL_LABEL_MIN_ZOOM, and regular
// detailed labels from DETAIL_LABEL_MIN_ZOOM.
export const CONTINENT_LABEL_MIN_ZOOM = UI_PANEL_THRESHOLD;
export const DETAIL_LABEL_MIN_ZOOM = PROJECTION_TRANSITION_END;

export interface ContinentPreset {
  label: string;
  /** [lng, lat] */
  center: [number, number];
  /** Must be >= MAP_MIN_ZOOM and < UI_PANEL_THRESHOLD. */
  zoom: number;
  /** Optional [lng, lat] for the continent label; defaults to center. */
  labelAnchor?: [number, number];
}

// Initial values; verify visually once the map runs.
export const CONTINENT_PRESETS: readonly ContinentPreset[] = [
  { label: 'Europe', center: [15, 54], zoom: 3 },
  { label: 'Asia', center: [90, 40], zoom: 3 },
  { label: 'Africa', center: [20, 5], zoom: 3 },
  { label: 'North America', center: [-100, 45], zoom: 3 },
  { label: 'South America', center: [-60, -15], zoom: 3 },
  { label: 'Oceania', center: [140, -25], zoom: 3 },
  { label: 'Antarctica', center: [0, -80], zoom: 3 },
];
