// Zoom constants for the World Map Foundation. Tune them here only.

// Minimum zoom: low enough that the full globe fits in the viewport.
// Independent of PROJECTION_TRANSITION_START: the user can zoom out further
// than the projection transition to see the whole planet.
export const MAP_MIN_ZOOM = 1;

// Maximum zoom: street-level detail.
export const MAP_MAX_ZOOM = 18;

// UI panel transition: the Sidebar and right panels slide out and the
// underwater scene gives way to the dark map background when zoom reaches
// this value, while the globe is still fully spherical. Moved from 5 to 3 so
// country names (from zoom 3) are not covered by the panels.
export const UI_PANEL_THRESHOLD = 3;

// Projection transition: the zoom range over which MapLibre blends
// vertical-perspective (globe) to mercator (flat map). The style JSON
// (public/map-styles/fiskekartan.json) must use the same two stops.
// Approved after visual comparison of 9-11, 7-9, 6-8 and 5-7.
export const PROJECTION_TRANSITION_START = 5;
export const PROJECTION_TRANSITION_END = 7;

// Label hierarchy (approved after the 2026 label experiments):
//   1-3   continent names
//   3-5   continent names fade out, English country names fade in
//   5-6   country names, capitals and the most important cities
//   6-7   country names and more large cities
//   7-7.5 the base style's detailed labels fade in
//   7.5+  the base style's detailed labels
export const CONTINENT_LABEL_MIN_ZOOM = MAP_MIN_ZOOM;
export const COUNTRY_LABEL_FADE_START = 3;
export const COUNTRY_LABEL_FADE_END = PROJECTION_TRANSITION_START;
export const CONTINENT_LABEL_MAX_ZOOM = COUNTRY_LABEL_FADE_END;

// Country label layers of the base style and the zoom each one starts at.
// Rank 1 (largest countries) first; rank 3+ (small states) last.
export const COUNTRY_LABEL_MIN_ZOOM: Readonly<Record<string, number>> = {
  label_country_1: 3,
  label_country_2: 4,
  label_country_3: 5,
};

// City tiers between the globe and the detailed map. Ranks come from the
// OpenMapTiles place layer (1 = most important).
export const CITY_MAJOR_MIN_ZOOM = 5; // capitals and cities of rank <= CITY_MAJOR_MAX_RANK
export const CITY_MAJOR_MAX_RANK = 3;
export const CITY_LARGE_MIN_ZOOM = 6; // cities of rank <= CITY_LARGE_MAX_RANK
export const CITY_LARGE_MAX_RANK = 6;

// Detailed labels start when the map is fully flat and fade in over LABEL_FADE_SPAN.
export const DETAIL_LABEL_MIN_ZOOM = PROJECTION_TRANSITION_END;
export const LABEL_FADE_SPAN = 0.5;

// Archipelago theme: the map colours blend from the base palette to the
// detail palette between MAP_COLOR_TRANSITION_START and +1. Terrain textures
// keep their own start, independent of labels and colours.
export const MAP_COLOR_TRANSITION_START = 10;
export const TERRAIN_TEXTURE_MIN_ZOOM = 11;

// Continent names fade out as their point nears the visible edge of the
// globe: fully visible within LIMB_FADE_START degrees of the view centre,
// gone at LIMB_FADE_END degrees.
export const CONTINENT_LABEL_LIMB_FADE_START = 50;
export const CONTINENT_LABEL_LIMB_FADE_END = 70;

export interface ContinentPreset {
  label: string;
  /** [lng, lat] */
  center: [number, number];
  /** Must be >= MAP_MIN_ZOOM and <= UI_PANEL_THRESHOLD. At the threshold the
   * shortcut opens the map view directly (approved). */
  zoom: number;
  /** Optional [lng, lat] for the continent label; defaults to center. */
  labelAnchor?: [number, number];
}

// Label anchors sit near each continent's centre so names stay on the
// visible globe; Europe's anchor is over the Baltic Sea, clear of Poland.
export const CONTINENT_PRESETS: readonly ContinentPreset[] = [
  { label: 'Europe', center: [15, 54], zoom: 3, labelAnchor: [19, 56] },
  { label: 'Asia', center: [90, 40], zoom: 3, labelAnchor: [95, 45] },
  { label: 'Africa', center: [20, 5], zoom: 3, labelAnchor: [20, 3] },
  { label: 'North America', center: [-100, 45], zoom: 3, labelAnchor: [-100, 42] },
  { label: 'South America', center: [-60, -15], zoom: 3, labelAnchor: [-60, -12] },
  { label: 'Oceania', center: [140, -25], zoom: 3, labelAnchor: [135, -25] },
  { label: 'Antarctica', center: [0, -80], zoom: 3, labelAnchor: [0, -82] },
];