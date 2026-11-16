# Implementation Plan: World Map Foundation

## Overview

This plan breaks the World Map Foundation into thirteen phases that can be developed and verified independently. Phases 1 and 2 set up the project scaffold and shared constants. Phase 3 provides the MapLibre map instance and MapContext on which Phases 4–12 all depend. Phase 6 (map style) must complete before Phase 7 and Phase 10. Phase 9 (auto-rotation) depends on both Phase 3 and Phase 10. Phase 13 is a full visual verification pass that depends on all prior phases.

The implementation language is **TypeScript** with React and Vite, as specified throughout the design document.

## Tasks

- [ ] 1. Project scaffold
  - [ ] 1.1 Create a Git feature branch named `feature/world-map-foundation` from the current HEAD on the main/master branch
    - Run `git checkout -b feature/world-map-foundation` from the repository root
    - Confirm the branch is active with `git branch --show-current`
    - _Requirements: all — this branch hosts all feature work_

  - [ ] 1.2 Initialise a React + TypeScript + Vite project inside the workspace root
    - Run `npm create vite@latest . -- --template react-ts` (or equivalent) to scaffold into the existing directory
    - Confirm `vite.config.ts`, `tsconfig.json`, `src/main.tsx`, and `src/App.tsx` are created
    - _Requirements: all — project foundation_

  - [ ] 1.3 Install runtime dependencies: `maplibre-gl`, `react`, `react-dom`
    - Run `npm install maplibre-gl react react-dom`
    - Confirm packages appear in `package.json` dependencies
    - _Requirements: 1, 2, 3, 5, 6, 7 — MapLibre drives the entire map and globe surface_

  - [ ]* 1.4 Install dev dependencies: `typescript`, `vitest`, `@testing-library/react`, `fast-check`, `@vitest/coverage-v8`
    - Run `npm install -D typescript vitest @testing-library/react @testing-library/user-event fast-check @vitest/coverage-v8 jsdom`
    - Add `vitest` configuration to `vite.config.ts` (environment: `jsdom`)
    - _Requirements: all — test toolchain_

  - [ ] 1.5 Create the prescribed folder structure
    - Create: `src/components/`, `src/config/`, `src/hooks/`, `public/map-styles/`
    - Add a `.gitkeep` placeholder in each empty directory so they are tracked by Git
    - _Requirements: all — directory layout referenced by every subsequent task_

  - [ ] 1.6 Configure TypeScript strict mode and ESLint
    - Set `"strict": true` in `tsconfig.json` and `tsconfig.app.json`
    - Confirm `eslint.config.js` (or `.eslintrc`) is present and covers `.ts` and `.tsx` files
    - _Requirements: all — type safety underpins all component and config code_

- [ ] 2. Zoom constants and configuration
  - [ ] 2.1 Create `src/config/mapConstants.ts` with all zoom constants and continent presets
    - Export `MAP_MIN_ZOOM = 1`, `MAP_MAX_ZOOM = 18`, `UI_PANEL_THRESHOLD = 5`, `PROJECTION_TRANSITION_START = 9`, `PROJECTION_TRANSITION_END = 11`
    - Export `CONTINENT_PRESETS` array with all seven entries (Europe, Asia, Africa, North America, South America, Oceania, Antarctica), each at zoom 3
    - Export `ContinentPreset` interface: `{ label: string; center: [number, number]; zoom: number }`
    - _Requirements: 2 AC-6, 5 AC-1, 7 AC-7_

  - [ ]* 2.2 Write unit tests for continent preset coordinate bounds
    - For each preset assert: `zoom >= MAP_MIN_ZOOM` AND `zoom < UI_PANEL_THRESHOLD`
    - For each preset assert: `center[0]` in `[-180, 180]` and `center[1]` in `[-90, 90]`
    - _Requirements: 2 AC-6_

  - [ ]* 2.3 Write property-based test for continent preset zoom bounds (Property 3)
    - **Property 3: All continent presets stay within globe zoom range**
    - Use fast-check `fc.constant` to enumerate all seven presets; assert `preset.zoom >= MAP_MIN_ZOOM && preset.zoom < UI_PANEL_THRESHOLD` for every member of `CONTINENT_PRESETS`
    - **Validates: Requirement 2 AC-6**
    - _Requirements: 2 AC-6_

- [ ] 3. MapLibre map instance and MapContext
  - [ ] 3.1 Create `src/components/MapLibreContainer.tsx`
    - Initialise a `maplibregl.Map` instance inside a `useEffect` on mount; store it in a `useRef`
    - Set `map.setMinZoom(MAP_MIN_ZOOM)` and `map.setMaxZoom(MAP_MAX_ZOOM)` inside the map `load` event handler
    - Accept `styleUrl: string`, `initialCenter: [number, number]`, `initialZoom: number` props
    - Set the map container div to `position: fixed; inset: 0; width: 100%; height: 100%; z-index: 1` and the canvas `background: transparent`
    - _Requirements: 1 AC-1, 5 AC-1, 6 AC-1, 7 AC-7_

  - [ ] 3.2 Implement MapContext and register the zoom event listener
    - Create `src/components/MapContext.ts` exporting `MapContext` with shape `{ map: maplibregl.Map | null; mapView: boolean }`
    - In `MapLibreContainer`, register a `zoom` event listener: set `mapView = map.getZoom() >= UI_PANEL_THRESHOLD`
    - Provide the context value via `MapContext.Provider` wrapping the component's children
    - _Requirements: 5 AC-1, 5 AC-2, 5 AC-3, 5 AC-4, 5 AC-6_

  - [ ]* 3.3 Write property-based test for zoom event listener — mapView correctness (Property 1)
    - **Property 1: mapView state matches zoom threshold**
    - Use fast-check `fc.array(fc.float({ min: MAP_MIN_ZOOM, max: MAP_MAX_ZOOM }))` to generate arbitrary zoom sequences; simulate each zoom event through the listener; assert `mapView === (finalZoom >= UI_PANEL_THRESHOLD)`
    - **Validates: Requirements 5 AC-1, 5 AC-2, 5 AC-6**
    - _Requirements: 5 AC-1, 5 AC-2, 5 AC-6_

  - [ ]* 3.4 Write property-based test for zoom sequences crossing the threshold (Property 2)
    - **Property 2: Panel transition is strictly reversible**
    - Generate sequences that cross `UI_PANEL_THRESHOLD` multiple times; verify `mapView` after each event equals `zoom >= UI_PANEL_THRESHOLD`; no event dropped or double-processed
    - **Validates: Requirements 5 AC-4, 5 AC-6**
    - _Requirements: 5 AC-4, 5 AC-6_

  - [ ]* 3.5 Write example test for zoom bounds after map load (Property 6)
    - **Property 6: Zoom bounds enforced at initialisation**
    - Mount `MapLibreContainer` in a test environment with a mock MapLibre instance; spy on `setMinZoom` and `setMaxZoom`; assert `setMinZoom(1)` and `setMaxZoom(18)` were each called exactly once after the `load` event fires
    - **Validates: Requirement 7 AC-7**
    - _Requirements: 7 AC-7_

- [ ] 4. BackgroundScene — underwater environment
  - [ ] 4.1 Create `src/components/BackgroundScene.tsx` with CSS gradient
    - Position: `fixed; inset: 0; z-index: 0; pointer-events: none`
    - Apply a CSS radial/linear gradient from deep navy (`#050d1a`) to deep teal (`#0a2a3a`)
    - Accept `reducedMotion: boolean` prop
    - _Requirements: 3 AC-1_

  - [ ] 4.2 Add Canvas2D light ray animation
    - Overlay a `<canvas>` element (same fixed/full-viewport sizing) inside `BackgroundScene`
    - Draw 3–6 semi-transparent green-teal beams radiating gently from above the globe; animate opacity and position in a `requestAnimationFrame` loop
    - Cancel the RAF loop and clear the canvas when `reducedMotion` is `true`
    - _Requirements: 3 AC-2, 8 AC-1, 8 AC-5_

  - [ ] 4.3 Add Canvas2D particle system
    - In the same Canvas2D loop, render sparse small particles (bubbles/debris) drifting slowly upward
    - Particle count must be tunable; default ≤ 40 particles; halve count when `window.innerWidth < 768`
    - Fully pause and clear particles when `reducedMotion` is `true`
    - _Requirements: 3 AC-3, 8 AC-1, 9 AC-1_

  - [ ] 4.4 Add fish silhouette decorative elements
    - Render 2–4 fish silhouette images (pike and perch) as absolutely-positioned `<img>` or inline SVG elements behind the globe
    - Set `opacity` low enough to remain atmospheric (suggested ≤ 0.15); no click/hover/tooltip/routing behaviour; `pointer-events: none`
    - Apply `animation-play-state: paused` when `reducedMotion` is `true`
    - _Requirements: 3 AC-4, 8 AC-1_

  - [ ] 4.5 Create `src/hooks/useReducedMotion.ts`
    - Wrap `window.matchMedia('(prefers-reduced-motion: reduce)')` in a React hook
    - Hook must re-fire when the OS preference changes during a session (use `addEventListener('change', ...)`)
    - Accept an optional `inAppOverride?: boolean` parameter; if set, return its value instead of the OS query result
    - _Requirements: 2 AC-3, 3 AC-5, 8 AC-1, 8 AC-3_

  - [ ]* 4.6 Write unit test for reducedMotion = true disabling animations
    - Mock `window.matchMedia` to return `{ matches: true }`; mount `BackgroundScene` with `reducedMotion={true}`; assert the Canvas2D animation RAF loop is not running and silhouette images have `animation-play-state: paused`
    - _Requirements: 8 AC-1_

  - [ ]* 4.7 Write property-based test for reduced-motion toggle sequences (Property 4)
    - **Property 4: Reduced motion disables animation**
    - Use fast-check to generate arbitrary sequences of `reducedMotion` boolean values and idle-timer-fire events; simulate them through the hook and animation state; assert that whenever the final value of `reducedMotion` is `true`, the Canvas2D animation loop is inactive
    - **Validates: Requirements 2 AC-3, 3 AC-5, 8 AC-1**
    - _Requirements: 2 AC-3, 3 AC-5, 8 AC-1_

- [ ] 5. Sidebar and UI chrome
  - [ ] 5.1 Create `src/components/Sidebar.tsx`
    - Apply `transform: translateX(-100%)` when `mapView` prop is `true`; apply `transform: translateX(0)` otherwise
    - CSS transition: `400ms ease-in-out` on `transform`; `transition: none` when `reducedMotion` prop is `true`
    - Add `will-change: transform`
    - _Requirements: 4 AC-1, 4 AC-2, 5 AC-3, 5 AC-4, 8 AC-1_

  - [ ] 5.2 Add navigation items and disabled placeholders to Sidebar
    - Render four navigation items in order: World Map, Fish Compendium, My Profile, Options — each Tab-reachable with an `aria-label` or visible label
    - Render Trophies and News as visually disabled elements: `opacity ≤ 0.6`, no `onClick`, `aria-disabled="true"`, `tabIndex={-1}`
    - _Requirements: 4 AC-3, 4 AC-4, 4 AC-5, 8 AC-4_

  - [ ] 5.3 Add bronze ornament and wave motif decorations
    - Apply decorative CSS borders or inline SVG wave/ornament elements consistent with the antique Greek wave visual language
    - Decorations must not cover or crowd navigation items
    - `pointer-events: none` on all purely decorative elements
    - _Requirements: 4 AC-1, 4 AC-2_

  - [ ] 5.4 Create `src/components/ContinentShortcut.tsx`
    - Render an accessible `<select>` (or ARIA listbox) listing the seven continents from `CONTINENT_PRESETS` in the prescribed order
    - On selection, call `map.flyTo({ center, zoom, speed: 1.2 })`
    - Ensure it is Tab-reachable with an `aria-label`
    - _Requirements: 2 AC-6, 8 AC-4, 9 AC-3_

  - [ ]* 5.5 Write unit test for Sidebar mid-transition reversal
    - Render `Sidebar` with `mapView={false}`; simulate zoom crossing `UI_PANEL_THRESHOLD` (set `mapView={true}`); then immediately set `mapView={false}` again; assert the CSS transform class matches the final `mapView` value
    - _Requirements: 5 AC-6_

  - [ ]* 5.6 Write property-based test for Sidebar visibility (Property 2 panel variant)
    - **Property 2 (panel variant): Sidebar visibility is strictly reversible**
    - Generate arbitrary sequences of `mapView` boolean transitions; assert that after each update the Sidebar CSS transform matches `mapView`
    - **Validates: Requirements 5 AC-4, 5 AC-6**
    - _Requirements: 5 AC-4, 5 AC-6_

- [ ] 6. Map style — OpenFreeMap Liberty customisation
  - [ ] 6.1 Download the Liberty style JSON from OpenFreeMap and copy it to `public/map-styles/fiskekartan.json`
    - Fetch from `https://tiles.openfreemap.org/styles/liberty` and save locally
    - Confirm the file is valid JSON before modifying it
    - _Requirements: 6 AC-3_

  - [ ] 6.2 Customise land, water, road, and label colours in Maputnik
    - Open `fiskekartan.json` in Maputnik (self-hosted or at [maputnik.github.io](https://maputnik.github.io))
    - Set land/background layers to dark forest-green (`#1a2e1a` range)
    - Set water layers to deep teal/blue (`#0a2a3a` range) — globe ocean remains transparent (see 6.3)
    - Set road layers to muted warm grey / dark grey
    - Set label layers to warm off-white (`#e8dfc8` range)
    - Confirm colours against `docs/design/02_world_map_karlskrona_style.png`
    - _Requirements: 6 AC-3_

  - [ ] 6.3 Set symbol layer `minzoom` and globe background transparency
    - In `fiskekartan.json`, set `minzoom: 5` (= `UI_PANEL_THRESHOLD`) on every symbol layer so labels are invisible on the globe
    - Set the style's `background-color` paint property to `transparent` for zoom < `PROJECTION_TRANSITION_START` (9)
    - Set `background-color` to the dark aquatic map colour for zoom > `PROJECTION_TRANSITION_END` (11), transitioning between the two values across zoom 9–11
    - _Requirements: 1 AC-2, 6 AC-3, 3 AC-1_

  - [ ] 6.4 Embed the globe-to-Mercator projection interpolate expression
    - Add the `projection` field to `fiskekartan.json`:
      ```json
      "projection": {
        "type": ["interpolate", ["linear"], ["zoom"], 9, "vertical-perspective", 11, "mercator"]
      }
      ```
    - Confirm the MapLibre canvas element has `background: transparent` applied via CSS in `MapLibreContainer`
    - _Requirements: 5 AC-1, 5 AC-2, 5 AC-3, 5 AC-5_

  - [ ] 6.5 Checkpoint — visual verification of the seamless projection transition *(manual)*
    - Load the app with `fiskekartan.json` wired into `MapLibreContainer`
    - Perform a slow continuous zoom from level 1 to 14: confirm globe morphs smoothly to flat map with no blank frames and no visible tile swap
    - Perform the reverse zoom 14 → 1: equally seamless
    - Confirm labels are absent below zoom 5 and appear at zoom 5 exactly
    - **This step requires manual visual inspection in a browser; it cannot be automated**
    - _Requirements: 5 AC-2, 5 AC-5, 6 AC-3_

- [ ] 7. 2D map display and navigation controls
  - [ ] 7.1 Create `src/components/MapControls.tsx`
    - Mount MapLibre `NavigationControl` with the compass enabled and zoom buttons disabled (custom buttons are used instead)
    - Render custom `+` and `−` zoom buttons; wire to `map.zoomIn()` / `map.zoomOut()`; respect `MAP_MIN_ZOOM` and `MAP_MAX_ZOOM` bounds
    - Render a static search placeholder `<button>` (magnifying-glass icon) with `aria-hidden="true"` and no click handler — matches Requirement 7 AC-16
    - Render a top-left menu icon (hamburger or equivalent) visible only in `Map_View` state; Tab-reachable with `aria-label="Open menu"`
    - _Requirements: 7 AC-7, 7 AC-15, 7 AC-16, 8 AC-4_

  - [ ] 7.2 Implement Compass control behaviour
    - When map bearing is 0°, apply a muted visual state to the compass indicator (e.g., `opacity: 0.4`)
    - When bearing ≠ 0°, restore full opacity
    - On compass click, call `map.easeTo({ bearing: 0 })` without altering zoom or centre
    - Compass is Tab-reachable with `aria-label="Reset to north"`
    - _Requirements: 7 AC-8, 7 AC-9, 7 AC-10, 8 AC-4_

  - [ ] 7.3 Disable map tilt and wire two-finger / right-click rotation
    - Set `pitchWithRotate: false` and `touchPitch: false` in the `maplibregl.Map` options to suppress tilt on all gestures
    - Confirm that right-click-drag rotates the map bearing without introducing pitch (native MapLibre behaviour; verify no custom override is needed)
    - Confirm two-finger rotation gesture on touch devices is active (native MapLibre `touchZoomRotate` default)
    - _Requirements: 7 AC-5, 7 AC-6_

  - [ ] 7.4 Preserve geographic context from globe to map (centre and zoom after Transition)
    - After the zoom-in Transition completes (`mapView` becomes `true`), confirm the map centre equals the geographic position that was in view on the globe at the transition moment
    - This is inherent to MapLibre's single-instance architecture (no reset on projection change); add an integration smoke test that records `map.getCenter()` just before `UI_PANEL_THRESHOLD` and asserts it is unchanged immediately after
    - _Requirements: 6 AC-5_

  - [ ] 7.5 Confirm tile-loading indicator behaviour
    - MapLibre GL JS renders a built-in loading indicator for unloaded tile areas via the `sourcedataloading` event; verify this is active with the Liberty style JSON by throttling the network in DevTools and confirming missing tile areas show a placeholder rather than a white flash
    - **Partial manual verification required**: confirm in-browser with throttled network
    - _Requirements: 6 AC-6_

  - [ ]* 7.6 Write integration test for continent flyTo accuracy
    - For each of the seven `CONTINENT_PRESETS`, call `map.flyTo({ center, zoom })` on a test map instance; after the animation completes, assert `Math.abs(map.getZoom() - preset.zoom) <= 0.1`
    - _Requirements: 2 AC-6_

- [ ] 8. My Location control
  - [ ] 8.1 Create `src/components/MyLocationControl.tsx` with GeolocationState machine
    - Define and export `GeolocationState` union type: `idle | loading | success | denied | unavailable`
    - Render the button near the zoom controls; Tab-reachable with `aria-label="Go to my location"`
    - Manage local state via `useState<GeolocationState>({ status: 'idle' })`
    - _Requirements: 7 AC-11_

  - [ ] 8.2 Implement geolocation request flow
    - Call `navigator.geolocation.getCurrentPosition()` only inside the button's click handler — never on mount, never on Transition
    - On success: set state to `success`, call `map.flyTo({ center: [lng, lat], zoom: 12 })`
    - On `PERMISSION_DENIED`: set state to `denied`; display inline message "Location access was denied. Enable location permissions in your browser settings to use this feature."
    - On `POSITION_UNAVAILABLE` or `TIMEOUT`: set state to `unavailable`; display inline message "Your current location could not be determined."; leave map position unchanged
    - Never attempt a background retry
    - _Requirements: 7 AC-11, 7 AC-12, 7 AC-13, 7 AC-14_

  - [ ]* 8.3 Write example test for geolocation not called during app init (Property 5)
    - **Property 5: Geolocation is never called before explicit user activation**
    - Spy on `navigator.geolocation.getCurrentPosition`; mount the app and simulate a full zoom-in Transition (zoom past `UI_PANEL_THRESHOLD`); assert the spy was **not** called; then simulate a click on the My Location button; assert the spy was called exactly once
    - **Validates: Requirements 7 AC-11, 7 AC-14**
    - _Requirements: 7 AC-11, 7 AC-14_

  - [ ]* 8.4 Write example test for permission-denied state and no map movement
    - Spy on `getCurrentPosition`; configure the spy to invoke the error callback with `PERMISSION_DENIED`; click the My Location button; assert state is `denied`, error message is rendered, and `map.flyTo` was not called
    - _Requirements: 7 AC-12_

- [ ] 9. Globe auto-rotation
  - [ ] 9.1 Implement `scheduleRotation()` and `spinGlobe()` in `MapLibreContainer`
    - Export the two functions (or house them in `src/hooks/useGlobeRotation.ts`) for testability
    - `IDLE_DELAY_MS = 10_000`; `isIdleRotating` and `userInteracting` are module-scoped (or ref-scoped) booleans
    - `spinGlobe()`: compute `degreesPerSecond = 360 / 120 = 3`; shift `center.lng -= degreesPerSecond`; call `map.easeTo({ center, duration: 1000, easing: n => n })`. Early-exit if `isIdleRotating === false` OR `userInteracting` OR `zoom >= UI_PANEL_THRESHOLD` OR `reducedMotion`
    - `map.on('moveend', spinGlobe)` — chains next step without resetting the idle timer
    - _Requirements: 2 AC-3, 2 AC-4, 2 AC-5_

  - [ ] 9.2 Wire user interaction event handlers for auto-rotation
    - `mousedown`: set `userInteracting = true`, `isIdleRotating = false`, clear `idleTimer`, call `map.stop()`
    - `mouseup` / `dragend` / `touchend`: set `userInteracting = false`, call `scheduleRotation()`
    - `wheel`: set `isIdleRotating = false`, call `scheduleRotation()`
    - Call `scheduleRotation()` once on initial map `load` to begin the first 10-second countdown
    - Under `reducedMotion`, never call `scheduleRotation()` and return immediately from `spinGlobe()`
    - _Requirements: 2 AC-3, 2 AC-4, 2 AC-5, 8 AC-1_

  - [ ]* 9.3 Write unit test: mousedown stops rotation and prevents center advance
    - Create a mock `map` with spies on `stop()`, `easeTo()`, and `getZoom()`; set `isIdleRotating = true`; fire `mousedown`; call `spinGlobe()`; assert `map.easeTo` was **not** called (center not advanced) and `map.stop()` was called
    - _Requirements: 2 AC-4_

  - [ ]* 9.4 Write unit test: moveend after drag does not advance center until 10 s timer
    - Fire `mousedown` (sets `isIdleRotating = false`), then `dragend`; immediately fire `moveend`; assert `map.easeTo` was not called; advance fake timers by 10 000 ms; assert `map.easeTo` is now called
    - _Requirements: 2 AC-3, 2 AC-5_

  - [ ]* 9.5 Write property-based test for rotation disabled under reducedMotion or not idle (Property 4 rotation variant)
    - **Property 4 (rotation variant): Reduced motion disables auto-rotation**
    - Use fast-check to generate arbitrary interleaved sequences of user interaction events and `reducedMotion` toggle changes; simulate them; assert `map.easeTo` (center advance) was never called when `reducedMotion === true` or `isIdleRotating === false`
    - **Validates: Requirements 2 AC-3, 8 AC-1**
    - _Requirements: 2 AC-3, 8 AC-1_

- [ ] 10. Globe-to-map UI panel transition
  - [ ] 10.1 Wire panel slide animations to mapView state in `App.tsx`
    - Pass `mapView` from `MapContext` to `<Sidebar>` and `<RightPanels>`
    - Add `<RightPanels>` placeholder component with `transform: translateX(100%)` when `mapView` is `true`; `400ms ease-in-out` transition; `will-change: transform`
    - Apply `transition: none` to both panels when `reducedMotion` is `true`
    - _Requirements: 5 AC-3, 5 AC-4, 8 AC-1_

  - [ ] 10.2 Verify mid-transition zoom reversal produces no stuck state *(partial manual)*
    - Zoom in past `UI_PANEL_THRESHOLD` (panels begin sliding out) then immediately zoom back; confirm CSS transitions run from their current progress position and panels return to visible without resetting to the start of the animation
    - This is inherent to CSS transition state driven by a live boolean prop; add a unit assertion that toggling `mapView` rapidly does not leave `transform` in an inconsistent state
    - _Requirements: 5 AC-6_

  - [ ] 10.3 Visual verification checkpoint — panel / projection coordination *(manual)*
    - Zoom from 1 to beyond 11 in a browser: confirm Sidebar slides out at zoom 5 while globe is still spherical; confirm projection blends from zoom 9 to 11; confirm no overlap between panel animation and projection blend
    - **This step requires manual visual inspection in a browser**
    - _Requirements: 5 AC-2, 5 AC-3, 5 AC-5_

- [ ] 11. Accessibility wiring
  - [ ] 11.1 Wire `useReducedMotion` to all animated components and verify aria attributes
    - Confirm `BackgroundScene`, `Sidebar`, `RightPanels`, and `MapLibreContainer` (auto-rotation) all receive the `reducedMotion` value from `useReducedMotion(inAppOverride)`
    - Confirm all interactive controls have `aria-label` or visible label: Sidebar nav items, +/− zoom, Compass, My Location, top-left menu icon, Continent dropdown
    - _Requirements: 8 AC-1, 8 AC-2, 8 AC-3, 8 AC-4_

  - [ ]* 11.2 Write unit test for keyboard operability and Tab order
    - Use `@testing-library/user-event` to Tab through all interactive controls in the `Main_Menu` state; assert each control receives focus in document order and can be activated via Enter or Space
    - _Requirements: 8 AC-4_

- [ ] 12. Responsive layout
  - [ ] 12.1 Implement mobile Sidebar — hamburger-toggle overlay (≤767 px)
    - On viewports ≤ 767 px, replace the always-visible sidebar with a hamburger `<button>` in the top-left of `<UIOverlay>`
    - When toggled open, the Sidebar overlays the map (does not push it); `z-index` above the MapLibre canvas
    - Hamburger button has `aria-expanded`, `aria-controls`, and `aria-label="Open navigation menu"` attributes
    - _Requirements: 4 AC-3, 9 AC-1_

  - [ ] 12.2 Apply responsive sizing to ContinentShortcut and all touch targets
    - On mobile (≤767 px), ensure the Continent dropdown is visible and operable within the open mobile Sidebar
    - Confirm all interactive controls have a minimum tap area of 44 × 44 px (use padding if icon is smaller)
    - _Requirements: 9 AC-3, 9 AC-4_

  - [ ] 12.3 Verify no horizontal overflow at 375 px viewport
    - Set `max-width: 100%; overflow-x: hidden` on `body` and the root app container
    - Open DevTools at 375 px width and confirm no element causes horizontal scroll
    - _Requirements: 9 AC-1, 9 AC-4_

- [ ] 13. Checkpoint — ensure all tests pass
  - Run `npx vitest --run` and confirm all unit and property-based tests pass with no failures or type errors.

- [ ] 14. End-to-end visual verification *(all manual)*
  - [ ] 14.1 Full zoom sweep and seamless projection blend
    - Perform slow continuous zoom from level 1 to 14: globe morphs to flat map; no blank frames; tiles remain continuous; labels appear at zoom 5; no white flash on the globe
    - Perform reverse zoom 14 → 1: equally seamless; globe reforms
    - _Requirements: 5 AC-2, 5 AC-5, 6 AC-1, 6 AC-3_

  - [ ] 14.2 Rapid mid-blend reversal at zoom 10
    - Zoom in to ~10 (mid-projection-blend) then immediately zoom back; confirm no stuck state, no crash, and the view returns to globe correctly
    - _Requirements: 5 AC-6_

  - [ ] 14.3 Labels appear exactly at zoom 5
    - Confirm city names and place labels are completely absent at zoom 4.9 and become visible at zoom 5.0
    - _Requirements: 1 AC-2_

  - [ ] 14.4 Mobile emulation: smooth transition and correct touch gestures
    - Open Chrome DevTools at 375 × 667 (iPhone SE profile); perform zoom-in Transition via pinch gesture; confirm transition is smooth with no frame drops; confirm single-finger pan, pinch-zoom, and two-finger rotation all work
    - _Requirements: 7 AC-2, 7 AC-4, 7 AC-6, 9 AC-2, 9 AC-4_

  - [ ] 14.5 Throttled network — loading indicator
    - Throttle the network to Slow 3G in DevTools; zoom into a tile-rich area; confirm that unloaded tile areas show a loading indicator and no white flash appears
    - _Requirements: 6 AC-6_

  - [ ] 14.6 Capture reference screenshots for regression baseline
    - Using Chrome DevTools at 1280 × 800 (desktop) and 375 × 667 (mobile), capture screenshots at zoom levels 1, 3, 5, 7, 9, 10, 11, 13
    - Save screenshots to `docs/regression/` for future style-change comparisons
    - **This is a manual documentation task; commit the images to the feature branch**
    - _Requirements: 5 AC-2, 6 AC-3_

## Notes

- Tasks marked with `*` are optional and may be skipped for a faster MVP, but property-based tests (Properties 1–5) provide high-confidence coverage of core invariants and are strongly recommended.
- **Visual verification steps** (6.5, 7.5 partial, 10.3, all of Phase 14) require manual browser inspection and cannot be replaced by automated tests.
- Phases 1 and 2 are prerequisites for all subsequent phases.
- Phase 3 (MapContext) must be complete before Phases 4–12 can begin.
- Phase 6 (map style) must be complete before Phase 7 and Phase 10.
- Phase 9 (auto-rotation) depends on Phase 3 and must be coordinated with Phase 10 so the `UI_PANEL_THRESHOLD` stop condition is wired before rotation goes live.
- Phase 13 (all-tests checkpoint) should be run before Phase 14 (visual verification).
- Do **not** include tasks for Fish Compendium content, authentication, Pin Creator, Favorites, or search functionality — these are out of scope per the requirements.
- Property tests reference named correctness properties from `design.md` §"Correctness Properties".
- Continent preset coordinates in `mapConstants.ts` are initial defaults and require a visual tuning pass once MapLibre is running (Phase 7, after Phase 6 style is live). No separate task is needed; this is an in-session adjustment during 7.6.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2"] },
    { "id": 1, "tasks": ["1.3", "1.4", "1.5", "1.6"] },
    { "id": 2, "tasks": ["2.1"] },
    { "id": 3, "tasks": ["2.2", "2.3", "3.1"] },
    { "id": 4, "tasks": ["3.2"] },
    { "id": 5, "tasks": ["3.3", "3.4", "3.5", "4.1", "5.1", "6.1"] },
    { "id": 6, "tasks": ["4.2", "4.3", "4.4", "4.5", "5.2", "5.3", "5.4", "6.2"] },
    { "id": 7, "tasks": ["4.6", "4.7", "5.5", "5.6", "6.3"] },
    { "id": 8, "tasks": ["6.4"] },
    { "id": 9, "tasks": ["6.5", "7.1", "10.1"] },
    { "id": 10, "tasks": ["7.2", "7.3", "7.4", "7.5", "9.1", "10.2"] },
    { "id": 11, "tasks": ["7.6", "8.1", "9.2", "10.3", "11.1"] },
    { "id": 12, "tasks": ["8.2", "9.3", "9.4", "9.5", "11.2", "12.1"] },
    { "id": 13, "tasks": ["8.3", "8.4", "12.2", "12.3"] },
    { "id": 14, "tasks": ["14.1", "14.2", "14.3", "14.4", "14.5", "14.6"] }
  ]
}
```
