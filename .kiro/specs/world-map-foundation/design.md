# Design Document: World Map Foundation

## Overview

The World Map Foundation is the visual and interactive core of Fiskekartan. It delivers an interactive 3D globe main menu set against an underwater environment, a seamless zoom-driven transition to a 2D fishing map, and the foundational navigation controls on which all future features will be built.

The entire rendering surface is a single **MapLibre GL JS 6.x** (6.18.0) instance. MapLibre's native globe projection eliminates any need for a separate Three.js canvas; the same WebGL context renders both the globe and the flat 2D map. The underwater background scene (a lake backdrop photo with natural sunlight, sparse Canvas2D particles and very faint fish silhouettes) lives in a separate DOM layer behind the MapLibre canvas — it never touches MapLibre's WebGL context.

The zoom constants govern every transition and label band in the system and are defined in one place (`src/config/mapConstants.ts`) so they can be tuned during visual testing without editing component code.

### Revision: Checkpoint 3 map review (owner-approved)

After comparing projection transitions at zoom 9–11, 7–9, 6–8 and 5–7 and several label layouts in the browser, the owner approved these changes, all already implemented:

- `UI_PANEL_THRESHOLD` moved from 5 to 3. Panels slide out and the underwater background gives way to the dark map background at zoom 3.
- The projection transition moved from zoom 9–11 to 5–7 (`PROJECTION_TRANSITION_START = 5`, `PROJECTION_TRANSITION_END = 7`). Measured results: no performance difference (about 16.8 ms mean frame time, roughly 60 FPS for both ranges); MapLibre draws one blended projection, so nothing is rendered twice; globe rendering stops exactly at the transition end.
- A new label hierarchy replaces the old "no labels below 5 / continents 5–11 / detail from 11" rule (see Label zoom rules). `DETAIL_LABEL_MIN_ZOOM` is now 7.
- Continent names fade out near the visible edge of the globe (`src/map/continentLabelLimbFade.ts`), and the continent label anchors moved toward geographic centres.
- Map colours (zoom 10 to 11) and terrain textures (zoom 11) are now controlled by their own constants, separate from labels.
- Continent shortcuts still fly to zoom 3, which equals the threshold and opens Map_View directly.

A later technical and visual review of how the globe-to-flat transition is implemented is planned (owner decision D-32 in the accounts-and-pins spec); it is not part of this revision.

## Architecture

```mermaid
graph TD
    A[App] --> B[BackgroundScene<br/>z-index 0 · fixed · full-viewport]
    A --> C[MapLibreContainer<br/>z-index 1 · fixed · full-viewport]
    A --> D[UIOverlay<br/>z-index 2]
    B --> B1[Lake backdrop photo<br/>natural sunlight from above]
    B --> B2[Canvas2D particles<br/>+ very faint fish silhouettes]
    C --> C1[MapLibre GL JS 6.x<br/>globe to Mercator via zoom interpolation]
    D --> D1[Sidebar<br/>slides left on Map_View]
    D --> D2[MapControls<br/>compass · zoom buttons · my-location]
    D --> D3[SearchPlaceholder<br/>static icon — no behaviour]
    D --> D4[RightPanels<br/>slides right on Map_View]
```

`<BackgroundScene>` and `<MapLibreContainer>` are `position: fixed; inset: 0` siblings. The MapLibre canvas uses a **transparent CSS background**, so the underwater scene is visible **around** the globe (outside the sphere). The globe itself is fully opaque: the style's land `background` layer and the `water` fills are opaque at every zoom, so the scene never shows through land or oceans. In Map_View (zoom >= `UI_PANEL_THRESHOLD`) the scene fades out and its animation loop stops (see Underwater background, globe only).

**Style loading:** `MapLibreContainer` fetches the self-hosted base style (`/map-styles/fiskekartan.json`), passes it through the pure function `buildMapStyle()` (see Label zoom rules), and creates the map with the resulting style object.

### Application state machine

| State | Active when | Globe projection | UI panels |
|-------|-------------|-----------------|-----------|
| `Main_Menu` | App load; zoom < `UI_PANEL_THRESHOLD` (3) | Globe / vertical-perspective | Sidebar and right panels visible |
| `Map_View` | zoom >= `UI_PANEL_THRESHOLD` (3) | Globe until zoom 5, blending to Mercator from 5 to 7, flat from 7 | Sidebar and right panels hidden |

Transitions are reversible at any point. Zooming back below `UI_PANEL_THRESHOLD` returns to `Main_Menu` with panels sliding back in.

### Zoom constants

```typescript
// src/config/mapConstants.ts

// Minimum zoom: low enough that the full globe fits in the viewport.
// Independent of the projection transition — the user can zoom out
// further than the transition start to see the whole planet.
export const MAP_MIN_ZOOM = 1;

// Maximum zoom: street-level detail.
export const MAP_MAX_ZOOM = 18;

// UI panel transition: the Sidebar and right panels slide out and the
// underwater scene gives way to the dark map background when zoom reaches
// this value, while the globe is still fully spherical. Moved from 5 to 3 so
// country names (from zoom 3) are not covered by the panels.
export const UI_PANEL_THRESHOLD = 3;

// Projection transition: the zoom range over which MapLibre blends
// vertical-perspective (globe) -> mercator (flat map). The style JSON
// (public/map-styles/fiskekartan.json) must use the same two stops.
// Approved after visual comparison of 9-11, 7-9, 6-8 and 5-7.
export const PROJECTION_TRANSITION_START = 5;
export const PROJECTION_TRANSITION_END   = 7;

// Label hierarchy (approved after the label experiments):
//   1-3   continent names
//   3-5   continent names fade out, English country names fade in
//   5-6   country names, capitals and the most important cities
//   6-7   country names and more large cities
//   7-7.5 the base style's detailed labels fade in
//   7.5+  the base style's detailed labels
export const CONTINENT_LABEL_MIN_ZOOM  = MAP_MIN_ZOOM;              // 1
export const COUNTRY_LABEL_FADE_START  = 3;
export const COUNTRY_LABEL_FADE_END    = PROJECTION_TRANSITION_START; // 5
export const CONTINENT_LABEL_MAX_ZOOM  = COUNTRY_LABEL_FADE_END;      // 5

// Country label layers of the base style and the zoom each one starts at.
export const COUNTRY_LABEL_MIN_ZOOM = {
  label_country_1: 3, label_country_2: 4, label_country_3: 5,
};

// City tiers between the globe and the detailed map (rank 1 = most important).
export const CITY_MAJOR_MIN_ZOOM = 5;  // capitals and cities of rank <= 3
export const CITY_MAJOR_MAX_RANK = 3;
export const CITY_LARGE_MIN_ZOOM = 6;  // cities of rank <= 6
export const CITY_LARGE_MAX_RANK = 6;

// Detailed labels start when the map is fully flat and fade in over 0.5 zoom.
export const DETAIL_LABEL_MIN_ZOOM = PROJECTION_TRANSITION_END; // 7
export const LABEL_FADE_SPAN       = 0.5;

// Colours and textures are separate from labels.
export const MAP_COLOR_TRANSITION_START = 10; // detail palette blends 10 -> 11
export const TERRAIN_TEXTURE_MIN_ZOOM   = 11;

// Continent names fade out near the globe edge (degrees from view centre).
export const CONTINENT_LABEL_LIMB_FADE_START = 50;
export const CONTINENT_LABEL_LIMB_FADE_END   = 70;
```

**Why these values?**

- `MAP_MIN_ZOOM = 1` lets the full globe sit comfortably in the viewport. It is also the first zoom at which continent names appear. Continent presets use zoom 3.
- `UI_PANEL_THRESHOLD = 3` (revised from 5) triggers the panel slide-out while the globe is fully spherical and before the country names that start at zoom 3 could be covered by the panels. A continent preset at zoom 3 therefore opens Map_View directly (owner-approved), so the preset zoom bound is "at most the threshold".
- `PROJECTION_TRANSITION_START = 5` / `PROJECTION_TRANSITION_END = 7` (revised from 9 / 11) is the owner's visual preference after comparing 9-11, 7-9, 6-8 and 5-7. It was measured to have no performance cost (about 16.8 ms mean frame time, roughly 60 FPS for both ranges). MapLibre draws one blended projection, so nothing is rendered twice, and globe rendering stops exactly at the transition end.
- The earlier concern about label collision artefacts at custom ranges far from MapLibre's 10-12 default (maplibre-gl-js issue #6542) is addressed by the label hierarchy: no detailed labels exist during the transition. They start at zoom 7, when the map is flat. Only country names and the city tiers are visible while the projection blends.
- The gap between `UI_PANEL_THRESHOLD` (3) and `PROJECTION_TRANSITION_START` (5) is intentional: two zoom levels with panels gone and the globe still fully spherical, before the map starts to flatten.

## Components and Interfaces

### Component: MapLibreContainer

**Purpose:** Mounts and owns the MapLibre GL JS map instance. Exposes a typed context so child components can access the `Map` object without prop-drilling.

**Interface:**

```typescript
interface MapContextValue {
  map: maplibregl.Map | null;
  mapView: boolean;          // true when zoom >= UI_PANEL_THRESHOLD
}
interface MapLibreContainerProps {
  styleUrl: string;          // path to self-hosted style JSON
  initialCenter: [number, number];
  initialZoom: number;
}
```

**Responsibilities:**
- Initialise the `maplibregl.Map` instance with globe projection style JSON.
- Register the `zoom` event listener that sets `mapView` state.
- Set `map.setMinZoom(MAP_MIN_ZOOM)` and `map.setMaxZoom(MAP_MAX_ZOOM)` on init.
- Provide `MapContext` to the React tree.

### Component: BackgroundScene

**Purpose:** Full-viewport decorative background rendered entirely behind MapLibre.

**Interface:**

```typescript
interface BackgroundSceneProps {
  reducedMotion: boolean;
}
```

**Responsibilities:**
- Render the lake backdrop photo (`src/assets/lake-backdrop.webp`, `background-size: cover`) with a light side vignette. Its natural sunlight replaces the earlier animated Canvas2D light rays, which were removed in the Checkpoint 2 redesign because they read as sweeping stage spotlights.
- Drive the Canvas2D animation loop for sparse drifting particles only.
- Render the placeholder fish silhouettes at very low opacity (0.03–0.04) until final artwork exists.
- Cancel all animation loops when `reducedMotion` is `true`.

### Component: Sidebar

**Purpose:** Left navigation panel visible in `Main_Menu` state; animates off-screen in `Map_View`.

**Interface:**

```typescript
interface SidebarProps {
  mapView: boolean;
  reducedMotion: boolean;
}
```

**Responsibilities:**
- Apply `transform: translateX(-100%)` when `mapView` is `true`.
- Render navigation items: World Map, Fish Compendium, My Profile, Options.
- Render Trophies and News as visually disabled non-interactive placeholders (opacity <= 60%, no click handler).
- Render the `ContinentShortcut` dropdown.
- Render bronze ornament and wave motif decorations.

### Component: MapControls

**Purpose:** HUD controls overlaid on the map.

**Interface:**

```typescript
interface MapControlsProps {
  map: maplibregl.Map | null;
  mapView: boolean;
}
```

**Responsibilities:**
- Mount MapLibre `NavigationControl` with compass enabled, zoom buttons disabled.
- Render custom `+` / `-` zoom buttons.
- Render the `MyLocationControl` button.
- Render the top-left menu icon (visible in `Map_View`).
- Render the `SearchPlaceholder` icon (non-interactive, no click handler).

### Component: ContinentShortcut

**Purpose:** Dropdown that flies the camera to a preset continent view.

**Interface:**

```typescript
interface ContinentPreset {
  label: string;
  center: [number, number];  // [lng, lat]
  zoom: number;              // must be >= MAP_MIN_ZOOM and <= UI_PANEL_THRESHOLD
  labelAnchor?: [number, number]; // optional continent label position, defaults to center
}
interface ContinentShortcutProps {
  map: maplibregl.Map | null;
  presets: ContinentPreset[];
}
```

**Responsibilities:**
- Render a `<select>` or accessible custom listbox listing the seven continents.
- On selection, call `map.flyTo({ center, zoom, speed: 1.2 })`.
- Cancel any active auto-rotation animation before flying.
- Reset the idle timer after `flyTo` completes.

### Component: MyLocationControl

**Purpose:** Button that requests Geolocation and centres the map on the user's position.

**Responsibilities:**
- Call `navigator.geolocation.getCurrentPosition()` only on explicit user activation.
- On success: `map.flyTo({ center: [lng, lat], zoom: 12 })`.
- On permission denied: display error message; do not retry automatically.
- On position unavailable / insufficient accuracy: display error message; leave map position unchanged.
- Never perform background GPS tracking.

### Component: MobileMenu

**Purpose:** Hamburger navigation used on viewports narrower than 768 px (Requirement 9 AC-5 to AC-7).

**Interface:**

```typescript
interface MobileMenuProps {
  mapView: boolean;   // Main_Menu content vs. Map_View menu content
}
```

**Responsibilities:**
- Render one menu `<button>` in the top-left corner, collapsed by default on load, with `aria-label="Open navigation menu"`, `aria-expanded`, and `aria-controls` pointing at the menu panel. The tap area is at least 44 × 44 px.
- In Main_Menu state, the open panel overlays the map and contains the four navigation items (World Map, Fish Compendium, My Profile, Options), the `ContinentShortcut` dropdown, and the Trophies and News placeholders, which stay non-interactive and visually disabled.
- In Map_View state, the same button opens the map menu (Fish Compendium, My Profile, Options) required by Requirement 7 AC-15, so mobile has one top-left menu control.
- Close on a second button press or the Escape key, and return focus to the menu button.
- On viewports 768 px or wider this component is not rendered; the desktop `Sidebar` and the Map_View menu icon in `MapControls` are used instead.

## Data Models

### ContinentPreset

```typescript
// Stored in mapConstants.ts. labelAnchor places the continent name near the
// continent's geographic centre; Europe's anchor is over the Baltic Sea.
export const CONTINENT_PRESETS: ContinentPreset[] = [
  { label: 'Europe',        center: [ 15,   54], zoom: 3, labelAnchor: [ 19,  56] },
  { label: 'Asia',          center: [ 90,   40], zoom: 3, labelAnchor: [ 95,  45] },
  { label: 'Africa',        center: [ 20,    5], zoom: 3, labelAnchor: [ 20,   3] },
  { label: 'North America', center: [-100,  45], zoom: 3, labelAnchor: [-100, 42] },
  { label: 'South America', center: [-60,  -15], zoom: 3, labelAnchor: [-60, -12] },
  { label: 'Oceania',       center: [140,  -25], zoom: 3, labelAnchor: [135, -25] },
  { label: 'Antarctica',    center: [  0,  -80], zoom: 3, labelAnchor: [  0, -82] },
];
```

**Validation rules:**
- `center[0]` (longitude) must be in range -180 to 180.
- `center[1]` (latitude) must be in range -90 to 90.
- `zoom` must be >= `MAP_MIN_ZOOM` and <= `UI_PANEL_THRESHOLD`.

All seven presets use zoom 3, which is above `MAP_MIN_ZOOM = 1` and equal to `UI_PANEL_THRESHOLD = 3`. At the threshold, navigating to a continent opens Map_View directly and the panels slide away (owner-approved); the globe is still fully spherical at zoom 3. Preset coordinates and label anchors have been tuned visually.

### GeolocationState

```typescript
type GeolocationState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'success'; position: [number, number] }
  | { status: 'denied' }
  | { status: 'unavailable' };
```

## Sequence Diagrams

### Zoom-in transition (Main_Menu to Map_View)

```mermaid
sequenceDiagram
    participant U as User
    participant ML as MapLibre
    participant RC as React (zoom listener)
    participant Sidebar
    U->>ML: scroll wheel / pinch zoom in
    ML->>RC: 'zoom' event fires continuously
    RC->>RC: getZoom() >= UI_PANEL_THRESHOLD (3)
    RC->>Sidebar: mapView=true, translateX(-100%)
    Note over ML: globe still fully spherical at zoom 3-5
    ML->>ML: zoom reaches PROJECTION_TRANSITION_START (5)
    Note over ML: shader begins blending globe to Mercator
    ML->>ML: zoom reaches PROJECTION_TRANSITION_END (7)
    Note over ML: fully Mercator, same tiles, no blank frames
```

The UI panels are hidden two zoom levels before the projection blend begins. The user sees: panels disappear — globe zooms in — globe gradually flattens — 2D map fills screen. Each step is visually distinct and seamless.

### Auto-rotation lifecycle

```mermaid
sequenceDiagram
    participant U as User
    participant T as Idle Timer (10 s)
    participant AR as spinGlobe()
    Note over T,AR: App loads — scheduleRotation() starts 10 s countdown
    T->>AR: timeout fires: isIdleRotating=true, spinGlobe()
    AR->>AR: center.lng -= 3, map.easeTo({center, duration:1000})
    AR->>AR: moveend fires — spinGlobe() chains next 1 s step
    AR->>AR: repeats — globe advances 3 deg/s westward
    U->>AR: mousedown
    AR->>AR: isIdleRotating=false, map.stop(), clear timer
    U->>AR: mouseup / dragend
    AR->>T: scheduleRotation() — fresh 10 s countdown
    Note over AR: moveend may still fire from stopped animation
    AR->>AR: spinGlobe() — isIdleRotating=false, exits immediately
    T->>AR: 10 s elapsed: isIdleRotating=true, spinGlobe() resumes
    Note over AR: zoom >= UI_PANEL_THRESHOLD stops spin regardless
```

### Geolocation flow

```mermaid
sequenceDiagram
    participant U as User
    participant ML as MyLocationControl
    participant Geo as navigator.geolocation
    participant Map as MapLibre
    U->>ML: click My Location button
    ML->>Geo: getCurrentPosition()
    alt Permission granted + position found
        Geo-->>ML: success callback (lat, lng)
        ML->>Map: flyTo({ center, zoom: 12 })
    else Permission denied
        Geo-->>ML: error (PERMISSION_DENIED)
        ML->>U: display "Location access denied" message
    else Position unavailable
        Geo-->>ML: error (POSITION_UNAVAILABLE / TIMEOUT)
        ML->>U: display "Could not determine location" message
    end
```

## MapLibre GL JS v6 integration

The project uses **MapLibre GL JS 6.18.0**, the latest stable v6 release. v6 was chosen over v5 because no map code existed yet, so the move costs nothing now and avoids a migration later.

**Security note.** `npm audit` flags `maplibre-gl <= 6.4.0` for the attribution sanitizer advisory GHSA-jrc7-96c5-q579. The v5.24.1 release notes show that the same fix (#8189) was also released for v5, so the advisory's range is wider than the real exposure. With 6.18.0 installed, `npm audit` reports 0 vulnerabilities.

**ES module imports.** v6 is published as ES modules only and has no default export. Code uses named or namespace imports:

```typescript
import { Map, NavigationControl, GPUInitializationError, setWorkerUrl } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
```

**Worker setup with Vite.** Bundlers must point MapLibre at its worker file once, before the first map is created (`src/map/maplibreSetup.ts`):

```typescript
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
setWorkerUrl(workerUrl);
```

The worker is then served from the app's own origin, so a future Content Security Policy only needs `worker-src 'self'` and `img-src data: blob: 'self'`.

**WebGL2 is required.** v6 removed WebGL1 support. When WebGL2 is unavailable, the `Map` constructor throws `GPUInitializationError` instead of returning a map. `MapLibreContainer` catches this error and shows a message instead of a blank screen (see Error Handling). Any other constructor error is shown with a generic message and logged to the console.

**Compatibility with the approved design**

| Design feature | v6 status |
|---|---|
| Globe projection and zoom-interpolated `vertical-perspective` → `mercator` expression | Supported; `projection.type` accepts `interpolate` expressions in the v6 style spec |
| `setProjection`, `NavigationControl` (compass), `GlobeControl` | Exported and unchanged |
| `easeTo`, `flyTo`, `rotateTo`, `stop`, `moveend` chaining (auto-rotation) | Unchanged public API |
| `pitchWithRotate: false`, `touchPitch: false` (no tilt) | Unchanged map options |
| Style JSON, GeoJSON continent label source, symbol layer `minzoom`/`maxzoom` | Unchanged |
| `map.transform` | Removed in v6; the design does not use it |
| `styleimagemissing` image resolution | Changed in v6; the design does not use it |
| Vector tile overscaling (`zoomLevelsToOverscale` default) | Changed in v6 and may alter label placement slightly; covered by the label visual checks in Checkpoint 2 |

**Testing.** Vitest runs ES modules natively. Unit tests replace `maplibre-gl` with the shared mock, so WebGL is never needed in tests.
## Globe and Projection

### Projection configuration

MapLibre GL JS (globe projection since 5.0; this project uses 6.18.0) accepts a `projection` field in the style spec that supports an `interpolate` expression over zoom:

```json
"projection": {
  "type": [
    "interpolate", ["linear"], ["zoom"],
    5, "vertical-perspective",
    7, "mercator"
  ]
}
```

This expression is embedded in the self-hosted style JSON (`public/map-styles/fiskekartan.json`) and uses the same two stops as `PROJECTION_TRANSITION_START` and `PROJECTION_TRANSITION_END`. At zoom 5 the view is fully globe; at zoom 7 it is fully Mercator; between those values MapLibre's internal `globeness` shader parameter blends them continuously. The same vector tile data drives both projections, so tiles are never swapped or reloaded during the transition — no blank frames are produced.

**Why zoom 5-7 and not the MapLibre default of 10-12?** (revised after the Checkpoint 3 map review)

The owner compared 9-11, 7-9, 6-8 and 5-7 in the browser and approved 5-7. Measured: about 16.8 ms mean frame time (roughly 60 FPS) for both ranges, so there is no performance reason to prefer the later range. MapLibre draws one blended projection, so nothing is rendered twice, and globe rendering stops exactly at zoom 7. The original reason for staying near the default (label collision artefacts at custom ranges, MapLibre issue #6542) no longer applies: no detailed labels are shown during the transition because they start at zoom 7, when the map is flat. The range is still verified visually (see Testing Strategy).

### Globe lighting

MapLibre GL JS globe renders a directional light creating a subtly lit hemisphere consistent with the approved design reference `01_world_map_startmenu_globe.png`. Natural colours on the globe come from the Natural Earth relief raster at 0.6 opacity, and a subtle teal atmosphere rim (style `sky`) adds depth without placing a filter over the globe (see Colour palette). The even, readable illumination across all landmasses required by Requirement 1 AC-3 is satisfied by MapLibre's built-in globe shader. No custom sun-angle simulation is needed.

### Underwater background, globe only

*Revised in the Checkpoint 2 visual redesign (P1). The earlier version made the land background transparent below zoom 9; that let the light rays and particles show through continents on the globe and during zoom 5–10.*

- **Opaque globe.** The style's `background` layer (the land colour) and the `water` fills are opaque at every zoom (`scripts/applyProjection.mjs`). The globe is a solid sphere. The MapLibre canvas has a transparent CSS background and the style has no `sky`, so the area outside the sphere is transparent and the `<BackgroundScene>` shows only around the globe.
- **Main menu only.** `MapLibreContainer` reports Map_View changes through `onMapViewChange`; `App` passes `hidden={mapView}` to `<BackgroundScene>`. When hidden, the scene fades to opacity 0 over `SCENE_FADE_MS` (600 ms), its Canvas2D loop stops (the last frame is kept for the fade, so nothing animates behind the detailed map), and the fish drift animation pauses. Zooming back below `UI_PANEL_THRESHOLD` fades it in and restarts the loop.
- **Reduced motion.** The scene switches without a fade and never animates.
- **Menus.** The scene sits below the map (z-index 0) and the menus (z-index 2 and above), so it never covers menus, labels or controls.

### Label zoom rules

*Revised after the Checkpoint 3 map review (owner-approved). This hierarchy replaces the earlier rule "no labels below 5, continents 5–11, detailed labels from 11".*

| Zoom | Labels shown |
|---|---|
| Below 1 (`CONTINENT_LABEL_MIN_ZOOM`, equal to `MAP_MIN_ZOOM`) | None |
| 1 to 3 | Continent names (opacity 0.6) |
| 3 to 5 | Continent names fade out; English country names fade in (rank 1 countries from zoom 3, rank 2 from 4, rank 3 and above from 5) |
| 5 to 6 | Country names, capitals and cities of rank 3 or better |
| 6 to 7 | Additionally cities of rank 4 to 6 |
| 7 (`DETAIL_LABEL_MIN_ZOOM`) to 7.5 | All other detailed labels of the base style fade in over `LABEL_FADE_SPAN` (0.5): remaining cities (rank above 6), towns, water names, local and multilingual names; text and icon opacity both fade |
| 7.5 and above | The base style's detailed labels |

Base layers whose own `minzoom` is above 7 keep it and fade in from there. Each city tier fades in over 0.5 zoom levels from its start zoom. No continent labels remain from zoom 5 on, and no detailed labels exist while the projection blends (5 to 7).

**Why the existing Liberty label layers cannot simply be enabled**

1. Continent features in the OpenMapTiles `place` layer (`class = continent`) are only written to tiles at zoom 0–3. OpenFreeMap generates its tiles with Planetiler's OpenMapTiles profile, whose `Place` layer sets `setZoomRange(0, 3)` for continent points. A style layer filtering on `class = continent` would therefore render nothing above zoom 3. Liberty also has no dedicated continent label layer.
2. Liberty's country label layers (`label_country_1`, `label_country_2`, `label_country_3`) have `maxzoom: 9`, and `label_state` has `minzoom: 5` and `maxzoom: 8`. Country and state points have no maximum tile zoom (Planetiler sets only a minimum zoom for them), so lifting the style `maxzoom` is safe.
3. Liberty contains 25 symbol layers (place, road, water, POI, house number and others) with minimum zooms from 0 upward. All of them except the country and city layers must be held back until zoom 7.

**Approach: `buildMapStyle()` applied at load time**

`src/map/buildMapStyle.ts` is a pure function. It takes the base style JSON (customised Liberty) and returns the style passed to MapLibre (the input is not mutated):

- **Country layers.** `label_country_1`, `label_country_2` and `label_country_3` get `minzoom` 3, 4 and 5 (`COUNTRY_LABEL_MIN_ZOOM`) and their `maxzoom` is removed. Their `text-field` becomes `['coalesce', ['get', 'name:en'], ['get', 'name_en'], ['get', 'name']]`, so each country shows one English name. They use `symbol-sort-key` from `rank`, and `text-opacity` interpolates from 0 at zoom 3 to 1 at zoom 5 (`COUNTRY_LABEL_FADE_START` to `COUNTRY_LABEL_FADE_END`). MapLibre resolves collisions.
- **City tiers.** `label_city_capital` becomes a band starting at `CITY_MAJOR_MIN_ZOOM` (5). `label_city` is split into three layers sharing its style: `label_city_major` (rank <= 3, from zoom 5), `label_city_large` (rank 4 to 6, from zoom 6) and `label_city` (rank above 6, from `DETAIL_LABEL_MIN_ZOOM`). A missing rank counts as 99. Each tier sorts by rank and fades text and icon opacity in over `LABEL_FADE_SPAN` from its start zoom.
- **All other symbol layers.** `minzoom` becomes `max(layer.minzoom ?? 0, DETAIL_LABEL_MIN_ZOOM)`, with a fade-in over `LABEL_FADE_SPAN` for text and icon opacity. If the layer's `maxzoom` is at or below the new `minzoom`, the `maxzoom` is removed so the layer is not permanently hidden.
- **Continent source and layer.** A GeoJSON source `continent-labels` holds seven point features generated in code from `CONTINENT_PRESETS` (English `label`, anchored at `labelAnchor` or the preset centre) with a `vis` property (default 1). One symbol layer `continent-label` has `minzoom: CONTINENT_LABEL_MIN_ZOOM` (1) and `maxzoom: CONTINENT_LABEL_MAX_ZOOM` (5). No external data or extra network request is involved.

Keeping these rules in code, instead of hand-editing layers in Maputnik, means the thresholds come from `mapConstants.ts`, survive later Maputnik colour edits, and can be unit- and property-tested without WebGL.

**Continent label styling.** The labels are subtle and match `01_world_map_startmenu_globe.png`:

- Font `Noto Sans Regular`, served by OpenFreeMap's glyph endpoint and already used by Liberty, so no extra font hosting is needed.
- Upper case with `text-letter-spacing` 0.3 and a `text-size` that grows from 11 px at zoom 1 to 15 px at zoom 5.
- Warm off-white text (`#e8dfc8`) with a dark-teal halo (`#0a2a3a`), at 0.6 opacity multiplied by `vis` until zoom 3, then fading to 0 at zoom 5 while country names fade in.
- No click or hover handlers are attached to the layer.

**Continent label edge fade (`src/map/continentLabelLimbFade.ts`).** Names on the far side or edge of the globe would look wrong, so each name fades as its anchor nears the visible edge:

- `angularDistance(a, b)` is the great-circle distance in degrees between two `[lng, lat]` points.
- `limbVisibility(center, anchor)` returns 1 within `CONTINENT_LABEL_LIMB_FADE_START` (50) degrees of the view centre, 0 at `CONTINENT_LABEL_LIMB_FADE_END` (70) degrees or beyond, and a linear value in between.
- `continentVisibility(center)` returns the value for every preset.
- `attachContinentLabelLimbFade(map)` listens to `move` and `styledata`, and schedules at most one `requestAnimationFrame` update per frame. Each update calls `setData` on the `continent-labels` source with the new `vis` values, and the layer's `text-opacity` multiplies by `vis`. It returns a function that removes the listeners and cancels a pending frame.

**Seamless transition.** The projection blends from zoom 5 to 7 and detailed labels start at zoom 7, which equals `PROJECTION_TRANSITION_END`, when the map has finished flattening. Detailed labels therefore never appear during the globe-to-Mercator blend. Only continent names (until 5), country names and the two top city tiers exist while it runs, so the collision-box misalignment described in MapLibre issue #6542 is not expected to be visible; this is checked in the visual verification checklist.

**Globe overview (below zoom 3).** Only continent names are shown; Requirement 1 AC-2 allows nothing else.

### Auto-rotation

Globe auto-rotation shifts the map **centre longitude** by a fixed number of degrees per second, using `map.easeTo()` called once per second and chained via `moveend`. This is the established pattern from the official Mapbox globe-spin example and is directly applicable to MapLibre GL JS.

**Why longitude shift, not `rotateTo()`?**

`map.rotateTo()` rotates the camera *bearing* — the compass direction the camera is pointing. Calling `rotateTo(getBearing() + 360)` rotates the viewport like a compass needle, not the globe geographically. It also normalises angles modulo 360°, so `getBearing() + 360` may evaluate to `getBearing() + 0`, producing no visible rotation. The correct approach for a globe spin is to move the geographic centre westward each step.

**Recommended pattern (after the official Mapbox globe-spin example):**

```
const SECONDS_PER_REVOLUTION = 120;   // one full 360° rotation takes 120 s
const MAX_SPIN_ZOOM = UI_PANEL_THRESHOLD;  // stop spinning when entering Map_View
const IDLE_DELAY_MS  = 10_000;             // Requirement 2 AC-3: 10 s before spin starts

let userInteracting = false;
let isIdleRotating  = false;
let idleTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleRotation() {
  // Always wait the full 10 s idle delay before (re)starting rotation.
  // This prevents moveend from bypassing the delay after manual navigation.
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    isIdleRotating = true;
    spinGlobe();
  }, IDLE_DELAY_MS);
}

function spinGlobe() {
  const zoom = map.getZoom();
  if (!isIdleRotating || userInteracting || zoom >= MAX_SPIN_ZOOM) return;

  // Degrees to advance in one second (2–5 deg/s per Requirement 2 AC-3)
  let degreesPerSecond = 360 / SECONDS_PER_REVOLUTION;  // = 3 deg/s

  // Slow down gradually as zoom approaches the panel threshold (3).
  // The spin range is now MAP_MIN_ZOOM (1) to MAX_SPIN_ZOOM (3).
  const factor = (MAX_SPIN_ZOOM - zoom) / (MAX_SPIN_ZOOM - MAP_MIN_ZOOM);
  // The 0.25 floor avoids stopping the spin at the threshold. It is a preliminary
  // technical value (owner-approved principle), to be verified when task 9 is built.
  degreesPerSecond *= Math.max(0.25, Math.min(1, factor));

  const center = map.getCenter();
  center.lng -= degreesPerSecond;  // shift westward
  map.easeTo({ center, duration: 1000, easing: n => n });
}

// moveend chains the next spin step — but only if isIdleRotating is already true.
// It does NOT restart the idle timer, so manual navigation always resets the delay.
map.on('moveend', spinGlobe);

map.on('mousedown', () => {
  userInteracting = true;
  isIdleRotating  = false;
  if (idleTimer) clearTimeout(idleTimer);
  map.stop();
});

map.on('mouseup',  () => { userInteracting = false; scheduleRotation(); });
map.on('dragend',  () => { userInteracting = false; scheduleRotation(); });
map.on('touchend', () => { userInteracting = false; scheduleRotation(); });
map.on('wheel',    () => { isIdleRotating = false; scheduleRotation(); });

// Start the initial idle countdown on load
scheduleRotation();
```

**How the idle delay is preserved after manual navigation:**
`moveend` calls `spinGlobe()` directly, which proceeds only if `isIdleRotating` is already `true`. Manual navigation (drag, zoom, flyTo) sets `isIdleRotating = false` and clears the timer. `spinGlobe()` then returns immediately on the next `moveend` without advancing the globe. `scheduleRotation()` is called on `mouseup`, `dragend`, `touchend`, and `wheel`, which starts a fresh 10-second countdown. The globe does not start spinning until that countdown completes. The `moveend` chain therefore never bypasses the idle delay.

Each `easeTo` call covers exactly one second of rotation. `map.stop()` cancels the in-progress step cleanly. This achieves a smooth 2–5°/s geographic globe rotation (Requirement 2 AC-3) without jitter and without bearing normalisation issues.

Auto-rotation is fully disabled when `prefers-reduced-motion` is active or the in-app Reduced Motion setting is enabled: `scheduleRotation()` is never called in that case, and `spinGlobe()` exits immediately if either flag is set.

## UI Transition Architecture

The zoom-in action drives two distinct transitions that are **decoupled by design** and separated by two zoom levels:

| Transition | Trigger zoom | What happens |
|---|---|---|
| **UI panel transition** | `UI_PANEL_THRESHOLD = 3` | Sidebar slides left; right panels slide right; the underwater background fades out |
| **Projection transition** | Zoom 5-7 | MapLibre shader blends globe to Mercator |

The gap between zoom 3 and zoom 5 is intentional: the user spends two zoom levels with panels gone and the globe still fully spherical, giving a sensation of flying in before the map flattens. The two transitions never overlap, simplifying debugging and visual verification.

### Intermediate state: zoom 3–5 (panels gone, globe still spherical)

When zoom crosses `UI_PANEL_THRESHOLD = 3`, the UI enters `Map_View` state and the panels animate out. However, the globe projection does not begin flattening until `PROJECTION_TRANSITION_START = 5`. Between those two values the application is in `Map_View` state but the visual is still a spherical globe.

The following clarifies which controls and behaviours are active in this range:

| Concern | Behaviour in zoom 3–5 |
|---|---|
| Sidebar / right panels | Hidden (translated off-screen). The map is full-screen. |
| Top-left menu icon | Visible — provides access to Compendium, Profile, Options |
| Compass, +/− zoom, My Location | Visible and fully interactive |
| Search placeholder icon | Visible (non-interactive) |
| Map labels | Continent names fade out and English country names fade in (3 to 5); detailed labels appear from zoom 7 |
| Auto-rotation | Stopped — `spinGlobe()` exits early when `zoom >= UI_PANEL_THRESHOLD` |
| Continent shortcuts | Remain in the hidden Sidebar; not reachable in this state |
| Globe drag rotation | Still active — the user can drag-rotate the globe as before |
| Pinch / scroll zoom | Active |
| Map bearing reset (compass click) | Active |
| Background scene (backdrop, particles, silhouettes) | Fades out at `UI_PANEL_THRESHOLD` and its animation loop stops (see Underwater background, globe only) |

This intermediate state is a deliberate part of the visual design: the user sees a full-screen spherical globe with no menu chrome, can still pan and zoom it, and then watches it gradually flatten as they zoom further in. No special mode switch is needed; `Map_View` state correctly covers zoom 3 through street level.

### Zoom event listener

```typescript
map.on('zoom', () => {
  const inMapView = map.getZoom() >= UI_PANEL_THRESHOLD;
  if (inMapView !== currentMapView) setMapView(inMapView);
});
```

### CSS transition details

| Element | Hidden state | Transition |
|---------|-------------|------------|
| `<Sidebar>` | `transform: translateX(-100%)` | `400ms ease-in-out` |
| `<RightPanels>` | `transform: translateX(100%)` | `400ms ease-in-out` |

Both use `will-change: transform`. The 400 ms duration is adjustable. Under `prefers-reduced-motion`, `transition: none` is applied and panels snap immediately.

**Mid-transition reversal (Requirement 5 AC-6):** Panel state is derived from the live zoom value, so reversal is automatic. If the user zooms in past `UI_PANEL_THRESHOLD` and immediately zooms back, the `zoom` event fires again, `mapView` flips to `false`, and CSS transitions run in reverse from their current position. No special reversal logic is required.

## Map Tile Provider and Style

### Tile provider

**OpenFreeMap** — free for commercial use, no API key, attribution handled automatically by MapLibre GL JS.

Reliability risk: no SLA; run by a single maintainer and funded by donations. Acceptable for hackathon phase. For production, evaluate self-hosting tiles via `planetiler` or a commercial fallback.

### Base style

**Liberty** customised via Maputnik, self-hosted at `public/map-styles/fiskekartan.json`.

Liberty is the actively maintained flagship style of OpenFreeMap with full feature parity. Dark and Fiord are darker but are forks of upstream-abandoned OpenMapTiles styles; their label quality and long-term maintenance are unverified. Both are worth inspecting as colour references in Maputnik, but Liberty is the more reliable foundation for custom styling.

**Dark** (OpenFreeMap fork of CARTO Dark Matter): dark background, light labels — the aesthetic direction is closest to what Fiskekartan needs and worth using as a colour reference.

**Fiord** (OpenFreeMap fork of CARTO Fiord Color): deep blue basemap designed for data visualisation overlay. The dark blue-green palette aligns closely with the approved visual identity and is worth using as a colour reference.

Both Dark and Fiord are available at `https://tiles.openfreemap.org/styles/dark` and `.../fiord` but are not listed on the OpenFreeMap Quick Start guide because they are unmodified forks and may have label quality issues.

### Colour palette (provisional)

*Revised in the Checkpoint 2 redesign: the earlier dark palette (land `#1a2e1a`, water `#0a2a3a`) made the map unreadable. The detailed map's visual style is still **provisional**; a further redesign of the detailed map is planned.*

Colours are applied by `scripts/recolorStyle.mjs` (re-runnable), and the land colour, projection and atmosphere by `scripts/applyProjection.mjs`.

| Map element | Current value |
|-------------|---------------|
| Land / background | Meadow green `#6e9b57`, opaque at every zoom (see Underwater background, globe only) |
| Forest / grass / parks | `#3f7a3b` at 0.55, `#86ad66` at 0.45, `#5f9450` at 0.6 |
| Wetlands | Solid muted grey-green `#7fa48a` at 0.55. Replaces Liberty's sprite pattern `wetland_bg_11` (pale beige tile with grass tufts) |
| Pedestrian areas | Solid `#d9cfb4`. Replaces the sprite pattern `pedestrian_polygon` |
| Water (ocean, lakes) | Blue-teal `#23668a` |
| Rivers / streams | `#2f7aa0` / `#3a82a6` |
| Residential / town areas | `#a9b08a` at zoom 9 to `#cbbf9c` at 12 |
| Buildings | Beige `#cdbf9e`, outline `#a99a78` |
| Roads | Motorway gold `#f0c463`, trunk/primary `#ecd28c`, secondary `#efe2b8`, minor `#f4ecd6`; dark casing `#4a3d26` |
| Boundaries | `#c9b98d` |
| Labels | Text `#fff8e6` with halo `#1d3324`; water labels `#e3f4fa` with halo `#174a63` |
| Natural Earth relief (globe) | Raster opacity 0.6 from zoom 0 to 4, fading to 0 at zoom 7. Chosen from a browser comparison of 0.35, 0.6 and 0.85: 0.35 looked flat, 0.85 washed out deserts |
| Globe atmosphere | Style `sky` with every colour set (teal `#1b5e57`, horizon `#8fe0cf`); `atmosphere-blend` 0.85 at zoom 0, 0.6 at 4, 0 at 6. Gives a soft rim and gentle shading; with pitch 0 the sky itself is never visible |
| Label zoom bands | Applied in code by `buildMapStyle()`, not edited in Maputnik (see Label zoom rules) |
| Continent labels | Warm off-white/bronze, about 60% opacity, dark-teal halo (see Label zoom rules) |
| Detail palette (archipelago theme) | `applyMapTheme()` in `src/map/mapTheme.ts` blends land, water, roads, waterways and buildings from the base palette to the detail palette between `MAP_COLOR_TRANSITION_START` (10) and 11 (see Map theme) |

### Map theme: colours, textures and labels are separate

*Revised after the Checkpoint 3 map review.* Previously the colour change, the terrain textures and the detailed labels were all tied to `DETAIL_LABEL_MIN_ZOOM`. Moving the labels to zoom 7 would have moved the colours and textures too, so they now have their own constants in `mapConstants.ts`:

| Concern | Constant | Value | Behaviour |
|---|---|---|---|
| Detail colour palette | `MAP_COLOR_TRANSITION_START` | 10 | Colours blend from the base palette at zoom 10 to the detail palette at zoom 11 (`detailColor()` in `mapTheme.ts`) |
| Terrain textures | `TERRAIN_TEXTURE_MIN_ZOOM` | 11 | Texture layers (forest, open ground, sand, water surface, neutral ground) start at zoom 11 and fade in over one zoom level |
| Detailed labels | `DETAIL_LABEL_MIN_ZOOM` | 7 | See Label zoom rules |

`applyMapTheme(style, theme, atlasUrl)` changes only the basemap. The caller owns the camera and all application overlays.

**Known visual issue (postponed to the detailed-map redesign):** at exactly zoom 12, town areas appear green. Liberty's `landuse_residential` layer has `maxzoom: 12` and the `building` layer starts at zoom 13, so neither draws at 12.

## Responsive Layout

The MapLibre canvas is `position: fixed; inset: 0; width: 100%; height: 100%` — it fills the viewport on all device sizes automatically.

**Mobile navigation (< 768 px), approved:** a hamburger menu button in the top-left corner opens the `MobileMenu` overlay. It is collapsed by default, has accessible name and expanded-state attributes, works with Enter, Space and Escape, and has a touch target of at least 44 × 44 px. The open overlay sits above the map instead of pushing it, so the globe stays visible behind it. The desktop `Sidebar` is not shown at these widths.

**Touch targets:** All interactive controls must have a minimum tap area of 44 x 44 px (WCAG 2.5.5). Actual visible icon size may be smaller if surrounding padding meets this minimum.

**Minimum viewport:** 375 px wide x 667 px tall (iPhone SE 2nd gen reference). No horizontal overflow; all text readable without zooming.

## Accessibility

| Animation | Stopped under reduced motion |
|-----------|------------------------------|
| Globe auto-rotation | `isIdleRotating` set to `false`; `spinGlobe()` exits early; `map.stop()` cancels in-progress step |
| Particles | Canvas2D loop cancelled; canvas cleared |
| Fish silhouettes | CSS `animation-play-state: paused` |
| Panel slide transitions | `transition: none` applied |

Reduced motion is detected via a custom React hook wrapping `window.matchMedia('(prefers-reduced-motion: reduce)')`. The hook re-fires when the OS preference changes during a session. It accepts an optional `inAppOverride` parameter so the future Options in-app toggle can be wired in without refactoring.

Keyboard navigation: MapLibre supports arrow-key pan and +/- zoom on the map canvas natively. All custom controls are reachable via Tab and operable via Enter/Space with accessible names via visible labels or `aria-label`.

## Error Handling

### Geolocation: permission denied

**Condition:** `GeolocationPositionError.PERMISSION_DENIED`
**Response:** Display inline error message: "Location access was denied. Enable location permissions in your browser settings to use this feature."
**Recovery:** No automatic retry. User must explicitly activate the My Location control again.

### Geolocation: position unavailable / timeout

**Condition:** `GeolocationPositionError.POSITION_UNAVAILABLE` or `TIMEOUT`
**Response:** Display inline error message: "Your current location could not be determined."
**Recovery:** Map position left unchanged. User may try again.

### WebGL2 unavailable

**Condition:** the `Map` constructor throws `GPUInitializationError` because the browser or device does not support WebGL2, or hardware acceleration is turned off.
**Response:** show a full-screen message in the underwater visual style instead of the map: "The map can't be displayed. Fiskekartan needs WebGL2, which this browser or device doesn't support or has turned off. Please try an up-to-date browser, or turn on hardware acceleration in your browser settings."
**Recovery:** no automatic retry. The message stays until the user reloads the page. The background scene still renders because it does not use WebGL.
### Tile load failure

**Condition:** Network error or OpenFreeMap returns non-2xx for a tile request.
**Response:** MapLibre GL JS renders a loading indicator in the failed tile area (Requirement 6 AC-6). No application-level error handler needed for individual tile failures.

## Testing Strategy

**Test environment note:** MapLibre GL JS needs WebGL, which jsdom does not provide. Unit and property-based tests mock `maplibre-gl`. Real rendering, projection blending and label behaviour are verified manually in a browser using the visual verification checklist.

### Unit testing

- Zoom event listener correctly sets `mapView` state at `UI_PANEL_THRESHOLD`.
- `ContinentPreset` coordinate validation: longitude in [-180, 180], latitude in [-90, 90], zoom in [MAP_MIN_ZOOM, UI_PANEL_THRESHOLD].
- Idle timer resets correctly on `mousedown`, `touchstart`, and `wheel` events.
- `useReducedMotion` hook returns correct value and re-fires on media query change.
- Geolocation state machine: all three outcomes (success, denied, unavailable).
- Auto-rotation: `map.stop()` is called on user interaction; `startRotation()` is not called when reduced motion is active.
- `buildMapStyle()`: country layers start at zoom 3, 4 and 5 with `maxzoom` removed and an English `text-field`; `label_city` is split into the three rank tiers starting at 5, 6 and `DETAIL_LABEL_MIN_ZOOM`; every other base symbol layer ends with `minzoom >= DETAIL_LABEL_MIN_ZOOM` and a fade-in; layers with a base `maxzoom` at or below their new `minzoom` have it removed; the `continent-label` layer (zoom 1 to 5) and `continent-labels` source exist with seven English names; the input style is not mutated.
- `continentLabelLimbFade`: `angularDistance` and `limbVisibility` return 1 within 50 degrees, 0 from 70 degrees and a linear value between; `attachContinentLabelLimbFade` updates at most once per frame and removes its listeners.
- `mapTheme`: colours blend from `MAP_COLOR_TRANSITION_START` (10) and texture layers start at `TERRAIN_TEXTURE_MIN_ZOOM` (11).
- `MobileMenu`: collapsed on first render; `aria-expanded` toggles; Escape closes it and returns focus; Trophies and News inside it are non-interactive.
- `MapLibreContainer`: when the mocked `Map` constructor throws `GPUInitializationError`, the WebGL2 message is rendered and no map instance is stored.

### Property-based testing

**Property test library:** fast-check

- For any zoom value z in `[MAP_MIN_ZOOM, MAP_MAX_ZOOM]`, `mapView === (z >= UI_PANEL_THRESHOLD)`.
- For any sequence of zoom events that crosses `UI_PANEL_THRESHOLD` k times, the final `mapView` state matches the final zoom comparison — no event is dropped or double-processed.
- For any `ContinentPreset` in the array, `zoom >= MAP_MIN_ZOOM` and `zoom <= UI_PANEL_THRESHOLD`.
- For any sequence of idle-timer-fire and user-interaction events interleaved with reduced-motion toggles, whenever `reducedMotion` is `true` at the end of the sequence, `startRotation()` has not been called after the last reduced-motion activation.
- For any generated set of base symbol layers with arbitrary `minzoom` and `maxzoom` values, and any zoom z in `[MAP_MIN_ZOOM, MAP_MAX_ZOOM]`, the layers visible at z after `buildMapStyle()` follow the label hierarchy bands (Property 7).

### Visual verification

The projection transition between zoom 5 and zoom 7 must be verified visually during development. The owner's Checkpoint 3 review of the 5-7 range is recorded in the Revision note. These checks cannot be replaced by unit tests; they confirm the seamless transition required by Requirement 5 AC-2.

**Checklist for the projection transition:**

| Scenario | Expected result |
|---|---|
| Slow continuous zoom from 1 to 14 | Globe morphs smoothly to flat map; no blank frames, no tile swap visible |
| Slow continuous zoom-out from 14 to 1 | Flat map morphs back to globe; equally seamless in reverse |
| Rapid zoom in past 7 then immediately back | No stuck state; transition reverses cleanly |
| Zoom to exactly 6 (mid-blend) and hold | Globe visibly flattening; only country names and the two top city tiers visible; no detailed labels; no crash |
| Panel animation (zoom past 3) | Sidebar slides out and the underwater background fades; globe still visible and spherical |
| Zoom from 2.9 to 3.0 | Continent names begin to fade out and rank 1 country names fade in; panels slide away |
| Zoom from 4.9 to 5.0 and 5.9 to 6.0 | Capitals and rank 1 to 3 cities appear at 5; rank 4 to 6 cities appear at 6; no flicker |
| Zoom from 6.9 to 7.5 and back | Detailed labels fade in over 0.5 zoom; no flicker or blank frames in either direction |
| Rotate the globe at zoom 2 | Continent names fade out near the globe edge and fade back in toward the centre |
| Zoom from 9.9 to 11.1 | Colours blend from the base to the detail palette between 10 and 11; textures appear from 11 |
| Mobile device (physical or emulated 375px) | No frame drops during transition; touch gestures control zoom smoothly |
| Slow tile connection (throttled in DevTools) | Loading indicator appears in unloaded areas; no white flash on the globe |

**Regression approach:** once the transition is confirmed visually, capture reference screenshots at zoom levels 1, 3, 5, 6, 7, 10, 11, 13 for a 1280x800 desktop viewport and a 375x667 mobile viewport. These serve as regression baselines for future style changes.

### Integration testing

- Verify the MapLibre map initialises without errors with the self-hosted Liberty style JSON.
- Verify `flyTo` completes to each continent preset and the resulting zoom is within +/-0.1 of the specified value.
- Verify that activating My Location without geolocation permission results in the denied error state and no map movement.
- Verify that `map.stop()` cancels an in-progress `rotateTo` animation and that `moveend` does not re-trigger `startRotation()` when reduced motion is active.

## Performance Considerations

- Canvas2D background runs on the main thread. Particle count must be tunable; halve it when `window.innerWidth < 768`. Test on a physical low-end Android device early.
- The Canvas2D loop draws only particles and stops entirely while the scene is hidden in Map_View.
- `will-change: transform` on `<Sidebar>` and `<RightPanels>` promotes them to compositor layers, keeping slide animations off the main thread.
- MapLibre GL JS handles all tile-fetching asynchronously on a worker thread; no additional optimisation needed at this phase.
- Globe auto-rotation uses 1-second `easeTo` steps chained via `moveend`. Each step is a short, bounded animation; there is no persistent RAF loop on the main thread. CPU impact is negligible during the idle spin.

## Security Considerations

- Geolocation is requested only on explicit user activation (Requirement 7 AC-11). No background GPS tracking at any time (Requirement 7 AC-14).
- The self-hosted style JSON references OpenFreeMap tile URLs. These are public read-only endpoints; no credentials are embedded.
- Map tile requests are sent to OpenFreeMap CDN servers. Each request discloses the client IP address and the geographic coordinates of the requested tile region to the tile provider and any intermediate CDN layer (Cloudflare, per OpenFreeMap ToS). This is inherent to any web-based tile map and consistent with OpenFreeMap's privacy policy. No personal account data, device identifiers, or Fiskekartan-specific metadata are transmitted by tile requests. The self-hosted style JSON is served from the application's own origin and discloses no tile coordinates.
- Geolocation coordinates are used only locally within the browser to centre the map; they are never explicitly transmitted to Fiskekartan's backend or to any third party by this feature. However, after the user activates My Location and the map flies to their position, subsequent tile requests will cover that geographic area, indirectly disclosing the approximate location to OpenFreeMap's CDN in the same way as any other map navigation. Users should be aware of this when deciding whether to use the My Location feature.

## Correctness Properties

### Property 1: mapView state matches zoom threshold (universal)

**Validates: Requirements 5 AC-1, 5 AC-2, 5 AC-6**

For any zoom value `z` in `[MAP_MIN_ZOOM, MAP_MAX_ZOOM]` supplied via a `zoom` event:

```
forall z in [MAP_MIN_ZOOM, MAP_MAX_ZOOM]:
  mapView === (z >= UI_PANEL_THRESHOLD)
```

No event is dropped or double-processed. If a sequence of zoom events crosses `UI_PANEL_THRESHOLD` k times, the final `mapView` value equals the result of comparing the final zoom value to `UI_PANEL_THRESHOLD`.

*fast-check*: generate arbitrary arrays of zoom values in `[MAP_MIN_ZOOM, MAP_MAX_ZOOM]`, replay them through the zoom listener, and assert the final state matches the final zoom comparison.

### Property 2: Panel transition is strictly reversible (universal)

**Validates: Requirements 5 AC-4, 5 AC-6**

For any sequence of zoom events that alternately crosses `UI_PANEL_THRESHOLD` up and down:

```
forall sequence s of zoom events:
  final mapView === (last(s) >= UI_PANEL_THRESHOLD)
```

The transition state never gets stuck on a value inconsistent with the current zoom.

*fast-check*: generate arbitrary-length sequences of zoom values that cross the threshold multiple times; assert the final `mapView` is correct after all events are processed.

### Property 3: All continent presets stay within globe zoom range (universal)

**Validates: Requirement 2 AC-6**

```
forall preset in CONTINENT_PRESETS:
  preset.zoom >= MAP_MIN_ZOOM
  AND preset.zoom <= UI_PANEL_THRESHOLD
```

This keeps every preset between the minimum zoom and the threshold. A preset exactly at `UI_PANEL_THRESHOLD` opens Map_View directly, which is the owner-approved behaviour; no preset may exceed the threshold, so a shortcut never lands inside the projection transition.

*fast-check*: enumerate all seven presets and assert the zoom bound property for each.

### Property 4: Reduced motion disables animation (universal)

**Validates: Requirements 2 AC-3, 3 AC-5, 8 AC-1**

```
forall reducedMotion in {true, false}:
  reducedMotion === true implies
    startRotation() was not called after the last reducedMotion activation
    AND canvasAnimationLoopActive === false
```

*fast-check*: generate arbitrary sequences of idle-timer-fire and user-interaction events, interleaved with reducedMotion toggle changes; assert that whenever reducedMotion ends in `true`, auto-rotation was not started and Canvas2D loops are inactive.

### Property 5: Geolocation is never called before explicit user activation (example)

**Validates: Requirements 7 AC-11, 7 AC-14**

The browser's `navigator.geolocation.getCurrentPosition` function must not be called during app initialisation, globe rendering, or Transition — only in direct response to a user activation of the My Location control.

*Example test*: spy on `getCurrentPosition`; mount the app, complete a zoom-in Transition, and assert the spy was not called. Then simulate a click on the My Location button and assert the spy was called exactly once.

### Property 6: Zoom bounds enforced at initialisation (example)

**Validates: Requirement 7 AC-7**

After `maplibregl.Map` initialises:

```
map.getMinZoom() === MAP_MIN_ZOOM    // = 1
map.getMaxZoom() === MAP_MAX_ZOOM    // = 18
```

*Example test*: initialise the map with the production config and assert both bounds immediately after the `load` event fires.

### Property 7: Label hierarchy zoom bands (universal)

**Validates: Requirements 6 AC-7, 6 AC-8, 6 AC-10, 6 AC-13**

*Revised after the Checkpoint 3 map review.* For any base style and any zoom `z` in `[MAP_MIN_ZOOM, MAP_MAX_ZOOM]`, let the visible symbol layers be those in the output of `buildMapStyle()` with `minzoom <= z < maxzoom` (missing `minzoom` = 0, missing `maxzoom` = infinity). Let the country layers be `label_country_1/2/3` and the city-tier layers be `label_city_capital`, `label_city_major`, `label_city_large`:

```
z < CONTINENT_LABEL_MIN_ZOOM (1)   -> no visible symbol layers
1 <= z < 3                          -> only 'continent-label' visible
3 <= z < 5                          -> 'continent-label' plus the country layers whose
                                       COUNTRY_LABEL_MIN_ZOOM <= z; no other symbol layer
5 <= z < DETAIL_LABEL_MIN_ZOOM (7)  -> 'continent-label' not visible; only country layers,
                                       label_city_capital, label_city_major (z >= 5) and
                                       label_city_large (z >= 6) are visible
z >= DETAIL_LABEL_MIN_ZOOM          -> 'continent-label' not visible
every other base symbol layer has minzoom >= DETAIL_LABEL_MIN_ZOOM and is visible at some zoom >= DETAIL_LABEL_MIN_ZOOM
```

*fast-check*: generate arrays of symbol layers with random `minzoom` and `maxzoom` values (including Liberty-like `maxzoom` 8 and 9, and the country and city layer ids), run `buildMapStyle()`, sample zoom values, and assert the rules above.

### Property 8: Continent edge fade is bounded and monotonic (universal)

**Validates: Requirements 6 AC-14**

For any view centre and any anchor, `limbVisibility(center, anchor)` is in `[0, 1]`, equals 1 when `angularDistance(center, anchor) <= CONTINENT_LABEL_LIMB_FADE_START`, equals 0 when it is `>= CONTINENT_LABEL_LIMB_FADE_END`, and never increases as the distance grows.

*fast-check*: generate pairs of `[lng, lat]` points, compute the visibility, and assert the bounds and monotonicity (compare two anchors at different distances along the same meridian).

## Dependencies

| Dependency | Version | Purpose |
|------------|---------|---------|
| maplibre-gl | ^6.18.0 | Globe rendering, 2D map, all built-in controls (ES modules only, requires WebGL2) |
| React / React DOM | ^19.x | Component tree, state, context |
| Vite | ^8.x | Dev server and build; serves the MapLibre worker |
| TypeScript | ~7.0 | Type checking (`tsc -b`) |
| oxlint | ^1.x | Linting (ships with the Vite React template) |
| Vitest, jsdom, Testing Library | latest | Unit and component tests |
| Maputnik | (dev tool) | Style JSON editing — not a runtime dependency |
| OpenFreeMap tile servers | — | Vector tile data |
| fast-check | ^4.x | Property-based testing |

## Open Items Before Implementation

The following items are open:

1. **Fish silhouette artwork** — the pike and perch silhouettes are simple placeholders, shown at very low opacity until final artwork exists (Requirement 3 AC-4).

2. **Continent preset coordinates** — the lat/lon values in `CONTINENT_PRESETS` may still get a visual tuning pass. The continent label anchors were moved toward geographic centres in the Checkpoint 3 map review (Europe's anchor is over the Baltic Sea).

3. **Earlier continent labels (done)** — implemented in the Checkpoint 3 map review: continent names now appear from zoom 1 and hand over to country names between zoom 3 and 5 (see Label zoom rules).

4. **Globe-to-flat transition review (future)** — a later technical and visual review of how the globe-to-flat transition is implemented is planned (owner decision D-32 in the accounts-and-pins spec). It is not part of this spec's current tasks.

5. **Detailed map visual style** — provisional; a further redesign is planned. The zoom-12 town-area issue is recorded under Colour palette.

6. **Brand emblem** — the Sidebar brand header currently shows the template `favicon.svg` (a purple lightning bolt), not a Fiskekartan emblem.

The mobile navigation pattern (hamburger menu, collapsed by default) is approved and no longer an open item.
