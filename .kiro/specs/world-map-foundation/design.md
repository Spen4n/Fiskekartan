# Design Document: World Map Foundation

## Overview

The World Map Foundation is the visual and interactive core of Fiskekartan. It delivers an interactive 3D globe main menu set against an underwater environment, a seamless zoom-driven transition to a 2D fishing map, and the foundational navigation controls on which all future features will be built.

The entire rendering surface is a single **MapLibre GL JS 5.x** instance. MapLibre's native globe projection eliminates any need for a separate Three.js canvas; the same WebGL context renders both the globe and the flat 2D map. The underwater background scene (gradient, light rays, particles, fish silhouettes) lives in a separate DOM layer behind the MapLibre canvas using CSS and Canvas2D — it never touches MapLibre's WebGL context.

Five independently configurable zoom constants govern every transition in the system and are defined in one place (`src/config/mapConstants.ts`) so they can be tuned during visual testing without editing component code.

## Architecture

```mermaid
graph TD
    A[App] --> B[BackgroundScene<br/>z-index 0 · fixed · full-viewport]
    A --> C[MapLibreContainer<br/>z-index 1 · fixed · full-viewport]
    A --> D[UIOverlay<br/>z-index 2]
    B --> B1[CSS gradient<br/>deep navy to teal]
    B --> B2[Canvas2D<br/>particles · light rays · fish silhouettes]
    C --> C1[MapLibre GL JS 5.x<br/>globe to Mercator via zoom interpolation]
    D --> D1[Sidebar<br/>slides left on Map_View]
    D --> D2[MapControls<br/>compass · zoom buttons · my-location]
    D --> D3[SearchPlaceholder<br/>static icon — no behaviour]
    D --> D4[RightPanels<br/>slides right on Map_View]
```

`<BackgroundScene>` and `<MapLibreContainer>` are `position: fixed; inset: 0` siblings. The MapLibre canvas uses a **transparent CSS background** so that the underwater gradient is visible through ocean areas while the globe is displayed. The MapLibre style's `background-color` paint property is set to `transparent` for zoom levels below `PROJECTION_TRANSITION_START`, so land polygons render over the underwater gradient while ocean areas remain see-through. At zoom levels above `PROJECTION_TRANSITION_END` the background colour transitions to the dark aquatic map colour so the 2D map has a solid ground.

### Application state machine

| State | Active when | Globe projection | UI panels |
|-------|-------------|-----------------|-----------|
| `Main_Menu` | App load; zoom < `UI_PANEL_THRESHOLD` | Globe / vertical-perspective | Sidebar and right panels visible |
| `Map_View` | zoom >= `UI_PANEL_THRESHOLD` | Blending toward Mercator | Sidebar and right panels hidden |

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

// UI panel transition: Sidebar and right panels animate out when zoom
// crosses this value. Chosen so panels disappear while the globe still
// looks clearly spherical — well before the projection blend begins.
export const UI_PANEL_THRESHOLD = 5;

// Projection transition: the zoom range over which MapLibre blends
// vertical-perspective (globe) -> mercator (flat map).
//
// MapLibre's default is zoom 10-12. We shift to 9-11 so the visual
// flattening completes before street-level tiles (zoom 12+) dominate.
// Staying near the default avoids the label collision artefacts that
// appear at extreme custom ranges such as 1-3 or 4-6.
// (Ref: github.com/maplibre/maplibre-gl-js/issues/6542)
//
// IMPORTANT: MAP_MIN_ZOOM does not need to equal PROJECTION_TRANSITION_START.
// These are independent concerns.
export const PROJECTION_TRANSITION_START = 9;
export const PROJECTION_TRANSITION_END   = 11;
```

**Why these values?**

- `MAP_MIN_ZOOM = 1` lets the full globe sit comfortably in the viewport. Continent presets use zoom 3, well above this floor and well below `UI_PANEL_THRESHOLD`.
- `UI_PANEL_THRESHOLD = 5` triggers the panel slide-out at a zoom level where the globe is still clearly spherical. The user sees panels disappear, then continues zooming in through several more levels before the projection begins to change.
- `PROJECTION_TRANSITION_START = 9` / `PROJECTION_TRANSITION_END = 11`: one zoom level earlier than MapLibre's 10-12 default. This completes the visual flattening before street-level tiles dominate while keeping the range close enough to the default to avoid significant label collision artefacts. The range must be verified visually (see Testing Strategy).
- The gap between `UI_PANEL_THRESHOLD` (5) and `PROJECTION_TRANSITION_START` (9) is intentional: the user spends four zoom levels in a state where panels are gone and the globe is still clearly spherical, giving a natural "flying in" sensation before the map flattens.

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
- Render CSS radial/linear gradient (deep navy `#050d1a` to deep teal `#0a2a3a`).
- Drive the Canvas2D animation loop for light rays and particles.
- Render absolutely-positioned fish silhouette images.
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
  zoom: number;              // must be >= MAP_MIN_ZOOM and < UI_PANEL_THRESHOLD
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

## Data Models

### ContinentPreset

```typescript
// Stored in mapConstants.ts — values to be verified against actual globe view
export const CONTINENT_PRESETS: ContinentPreset[] = [
  { label: 'Europe',        center: [ 15,   54], zoom: 3 },
  { label: 'Asia',          center: [ 90,   40], zoom: 3 },
  { label: 'Africa',        center: [ 20,    5], zoom: 3 },
  { label: 'North America', center: [-100,  45], zoom: 3 },
  { label: 'South America', center: [-60,  -15], zoom: 3 },
  { label: 'Oceania',       center: [140,  -25], zoom: 3 },
  { label: 'Antarctica',    center: [  0,  -80], zoom: 3 },
];
```

**Validation rules:**
- `center[0]` (longitude) must be in range -180 to 180.
- `center[1]` (latitude) must be in range -90 to 90.
- `zoom` must be >= `MAP_MIN_ZOOM` and < `UI_PANEL_THRESHOLD`.

All seven presets use zoom 3, which is above `MAP_MIN_ZOOM = 1` and below `UI_PANEL_THRESHOLD = 5`. Navigating to a continent therefore always keeps the view in `Main_Menu` state. Preset coordinates are initial defaults and must be verified visually once MapLibre is running.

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
    RC->>RC: getZoom() >= UI_PANEL_THRESHOLD (5)
    RC->>Sidebar: mapView=true, translateX(-100%)
    Note over ML: globe still clearly spherical at zoom 5-8
    ML->>ML: zoom reaches PROJECTION_TRANSITION_START (9)
    Note over ML: shader begins blending globe to Mercator
    ML->>ML: zoom reaches PROJECTION_TRANSITION_END (11)
    Note over ML: fully Mercator, same tiles, no blank frames
```

The UI panels are fully hidden well before the projection blend begins. The user sees: panels disappear — globe zooms in — globe gradually flattens — 2D map fills screen. Each step is visually distinct and seamless.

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

## Globe and Projection

### Projection configuration

MapLibre GL JS 5.0 accepts a `projection` field in the style spec that supports an `interpolate` expression over zoom:

```json
"projection": {
  "type": [
    "interpolate", ["linear"], ["zoom"],
    9, "vertical-perspective",
    11, "mercator"
  ]
}
```

This expression is embedded in the self-hosted style JSON (`public/map-styles/fiskekartan.json`). At zoom 9 the view is fully globe; at zoom 11 it is fully Mercator; between those values MapLibre's internal `globeness` shader parameter blends them continuously. The same vector tile data drives both projections, so tiles are never swapped or reloaded during the transition — no blank frames are produced.

**Why zoom 9-11 and not the MapLibre default of 10-12?**

Shifting to 9-11 starts the visual flattening one zoom level earlier, completing it before street-level tiles (zoom 12+) dominate the view. The MapLibre issue tracker documents that label collision artefacts become severe at extreme custom ranges (1-3, 4-6) and are negligible at values near the default. Zoom 9-11 stays close enough to 10-12 that artefacts are not expected to be visible. The range must be verified during development (see Testing Strategy).

### Globe lighting

MapLibre GL JS globe renders a directional light creating a subtly lit hemisphere consistent with the approved design reference `01_world_map_startmenu_globe.png`. The even, readable illumination across all landmasses required by Requirement 1 AC-3 is satisfied by MapLibre's built-in globe shader. No custom sun-angle simulation is needed.

### Underwater background transparency

The MapLibre canvas element receives `background: transparent` via CSS. The Liberty style JSON's `background-color` layer paint value is set to `transparent` for zoom levels below `PROJECTION_TRANSITION_START` (9). This ensures the `<BackgroundScene>` gradient is visible through ocean areas of the globe. At zoom levels above `PROJECTION_TRANSITION_END` (11) the background colour is the dark aquatic map colour so the 2D map has a solid ground.

Land polygons render on top of the transparent ocean, so the underwater gradient is visible only through ocean areas — exactly as the approved design reference shows.

### Label suppression on the globe

All symbol layers (city names, country labels, road labels, place names) in the custom Liberty style JSON receive a `minzoom` value equal to `UI_PANEL_THRESHOLD` (5). Labels are therefore invisible while the user is in `Main_Menu` state and appear only once the user has zoomed into `Map_View`. This is a style-layer property set during the Maputnik customisation session and requires no runtime JavaScript.

The globe therefore shows clean landmass geometry with no text clutter, consistent with the approved design reference `01_world_map_startmenu_globe.png` and Requirement 1 AC-2.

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

  // Slow down gradually above zoom 3
  if (zoom > 3) {
    const factor = (MAX_SPIN_ZOOM - zoom) / (MAX_SPIN_ZOOM - 3);
    degreesPerSecond *= factor;
  }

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

The zoom-in action drives two distinct transitions that are **decoupled by design** and separated by four zoom levels:

| Transition | Trigger zoom | What happens |
|---|---|---|
| **UI panel transition** | `UI_PANEL_THRESHOLD = 5` | Sidebar slides left; right panels slide right |
| **Projection transition** | Zoom 9-11 | MapLibre shader blends globe to Mercator |

The gap between zoom 5 and zoom 9 is intentional: the user spends several zoom levels with panels gone and the globe still clearly spherical, giving a natural sensation of flying in before the map flattens. The two transitions never overlap, simplifying debugging and visual verification.

### Intermediate state: zoom 5–9 (panels gone, globe still spherical)

When zoom crosses `UI_PANEL_THRESHOLD = 5`, the UI enters `Map_View` state and the panels animate out. However, the globe projection does not begin flattening until `PROJECTION_TRANSITION_START = 9`. Between those two values the application is in `Map_View` state but the visual is still a spherical globe.

The following clarifies which controls and behaviours are active in this range:

| Concern | Behaviour in zoom 5–9 |
|---|---|
| Sidebar / right panels | Hidden (translated off-screen). The map is full-screen. |
| Top-left menu icon | Visible — provides access to Compendium, Profile, Options |
| Compass, +/− zoom, My Location | Visible and fully interactive |
| Search placeholder icon | Visible (non-interactive) |
| Auto-rotation | Stopped — `spinGlobe()` exits early when `zoom >= UI_PANEL_THRESHOLD` |
| Continent shortcuts | Remain in the hidden Sidebar; not reachable in this state |
| Globe drag rotation | Still active — the user can drag-rotate the globe as before |
| Pinch / scroll zoom | Active |
| Map bearing reset (compass click) | Active |
| Background scene (particles, rays, silhouettes) | Remains visible until `PROJECTION_TRANSITION_START`; may be faded out as a future refinement |

This intermediate state is a deliberate part of the visual design: the user sees a full-screen spherical globe with no menu chrome, can still pan and zoom it, and then watches it gradually flatten as they zoom further in. No special mode switch is needed; `Map_View` state correctly covers zoom 5 through street level.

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

### Colour direction for the green/blue palette

| Map element | Target override |
|-------------|----------------|
| Land / background | Dark forest green (`#1a2e1a` range) |
| Water (ocean, lakes) | Deep teal/blue (`#0a2a3a` range) — transparent on globe |
| Water (rivers) | Slightly lighter teal |
| Roads (motorway) | Muted warm grey |
| Roads (secondary) | Dark grey, low contrast |
| Labels (city names) | Warm off-white (`#e8dfc8` range) |
| National parks / forests | Darker green, subtle |
| Buildings | Very dark, near-invisible |
| Background (globe ocean) | Transparent (see Globe section above) |
| Symbol layer minzoom | `UI_PANEL_THRESHOLD` (5) across all symbol layers |

Exact hex values must be confirmed against `02_world_map_karlskrona_style.png` during the Maputnik session.

## Responsive Layout

The MapLibre canvas is `position: fixed; inset: 0; width: 100%; height: 100%` — it fills the viewport on all device sizes automatically.

**Mobile Sidebar (<= 767 px):** Hidden by default, toggled by a hamburger button in the top-left of `<UIOverlay>`. When open it overlays the map rather than pushing it, keeping the globe fully visible. Exact mobile layout to be confirmed before implementation (see Open Items).

**Touch targets:** All interactive controls must have a minimum tap area of 44 x 44 px (WCAG 2.5.5). Actual visible icon size may be smaller if surrounding padding meets this minimum.

**Minimum viewport:** 375 px wide x 667 px tall (iPhone SE 2nd gen reference). No horizontal overflow; all text readable without zooming.

## Accessibility

| Animation | Stopped under reduced motion |
|-----------|------------------------------|
| Globe auto-rotation | `isIdleRotating` set to `false`; `spinGlobe()` exits early; `map.stop()` cancels in-progress step |
| Particles | Canvas2D loop cancelled; canvas cleared |
| Light rays | Canvas2D loop cancelled |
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

### Tile load failure

**Condition:** Network error or OpenFreeMap returns non-2xx for a tile request.
**Response:** MapLibre GL JS renders a loading indicator in the failed tile area (Requirement 6 AC-6). No application-level error handler needed for individual tile failures.

## Testing Strategy

### Unit testing

- Zoom event listener correctly sets `mapView` state at `UI_PANEL_THRESHOLD`.
- `ContinentPreset` coordinate validation: longitude in [-180, 180], latitude in [-90, 90], zoom in [MAP_MIN_ZOOM, UI_PANEL_THRESHOLD).
- Idle timer resets correctly on `mousedown`, `touchstart`, and `wheel` events.
- `useReducedMotion` hook returns correct value and re-fires on media query change.
- Geolocation state machine: all three outcomes (success, denied, unavailable).
- Auto-rotation: `map.stop()` is called on user interaction; `startRotation()` is not called when reduced motion is active.

### Property-based testing

**Property test library:** fast-check

- For any zoom value z in `[MAP_MIN_ZOOM, MAP_MAX_ZOOM]`, `mapView === (z >= UI_PANEL_THRESHOLD)`.
- For any sequence of zoom events that crosses `UI_PANEL_THRESHOLD` k times, the final `mapView` state matches the final zoom comparison — no event is dropped or double-processed.
- For any `ContinentPreset` in the array, `zoom >= MAP_MIN_ZOOM` and `zoom < UI_PANEL_THRESHOLD`.
- For any sequence of idle-timer-fire and user-interaction events interleaved with reduced-motion toggles, whenever `reducedMotion` is `true` at the end of the sequence, `startRotation()` has not been called after the last reduced-motion activation.

### Visual verification

The projection transition between zoom 9 and zoom 11 must be verified visually during development. These checks cannot be replaced by unit tests; they confirm the seamless transition required by Requirement 5 AC-2.

**Checklist for the projection transition:**

| Scenario | Expected result |
|---|---|
| Slow continuous zoom from 1 to 14 | Globe morphs smoothly to flat map; no blank frames, no tile swap visible |
| Slow continuous zoom-out from 14 to 1 | Flat map morphs back to globe; equally seamless in reverse |
| Rapid zoom in past 11 then immediately back | No stuck state; transition reverses cleanly |
| Zoom to exactly 10 (mid-blend) and hold | Globe visibly flattening; labels still absent below zoom 5; no crash |
| Panel animation (zoom past 5) | Sidebar slides out; globe still visible and spherical behind it |
| Labels first appear | Visible at zoom 5 exactly; none visible below 5 |
| Mobile device (physical or emulated 375px) | No frame drops during transition; touch gestures control zoom smoothly |
| Slow tile connection (throttled in DevTools) | Loading indicator appears in unloaded areas; no white flash on the globe |

**Regression approach:** once the transition is confirmed visually, capture reference screenshots at zoom levels 1, 3, 5, 7, 9, 10, 11, 13 for a 1280x800 desktop viewport and a 375x667 mobile viewport. These serve as regression baselines for future style changes.

### Integration testing

- Verify the MapLibre map initialises without errors with the self-hosted Liberty style JSON.
- Verify `flyTo` completes to each continent preset and the resulting zoom is within +/-0.1 of the specified value.
- Verify that activating My Location without geolocation permission results in the denied error state and no map movement.
- Verify that `map.stop()` cancels an in-progress `rotateTo` animation and that `moveend` does not re-trigger `startRotation()` when reduced motion is active.

## Performance Considerations

- Canvas2D background runs on the main thread. Particle count must be tunable; halve it when `window.innerWidth < 768`. Test on a physical low-end Android device early.
- If Canvas2D animation causes frame drops, light rays can fall back to CSS `@keyframes` opacity animation.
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
  AND preset.zoom < UI_PANEL_THRESHOLD
```

This ensures that flying to a continent never reaches `UI_PANEL_THRESHOLD`, which would unintentionally trigger the Map_View transition.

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

## Dependencies

| Dependency | Version | Purpose |
|------------|---------|---------|
| maplibre-gl | ^5.x | Globe rendering, 2D map, all built-in controls |
| React | ^18.x | Component tree, state, context |
| Maputnik | (dev tool) | Style JSON editing — not a runtime dependency |
| OpenFreeMap tile servers | — | Vector tile data |
| fast-check | ^3.x | Property-based testing |

## Open Items Before Implementation

The following items require a decision before implementation begins:

1. **Mobile Sidebar pattern** — the design proposes a hamburger-toggle overlay on viewports <= 767 px. Confirm this approach or choose an alternative (collapsed icon-only rail, bottom sheet).

2. **Fish silhouette artwork** — pike and perch SVG silhouettes are on the critical path for the background scene (Requirement 3 AC-4). Confirm whether assets exist or whether a CSS-shape placeholder is acceptable for the initial build.

3. **Continent preset coordinates** — the initial lat/lon/zoom values in `CONTINENT_PRESETS` are reasonable defaults but require a visual tuning pass once MapLibre is running. No decision needed now.

4. **Final hex colour palette** — confirm land/water/road/label colour values against `02_world_map_karlskrona_style.png` before the Maputnik session.
