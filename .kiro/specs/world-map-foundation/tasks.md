# Implementation Plan: World Map Foundation

## Overview

This plan implements the World Map Foundation in TypeScript with React, Vite and MapLibre GL JS, as specified in design.md. The fourteen phases are grouped into four review checkpoints. Phase 15 records the owner-approved Checkpoint 3 map review revisions (zoom constants, label hierarchy, projection range), which were implemented after Phase 6. Work happens in the existing repository on the existing branch `feature/fiskekartan-mvp`.

| Checkpoint | Phases | Scope |
|---|---|---|
| 1 — Foundation | 1–3 | Project setup, zoom configuration, MapLibre map instance |
| 2 — Visual Design | 4–6 | Underwater environment, menus, globe appearance, map style and label bands |
| 3 — Functionality | 7–12 | Map controls, geolocation, globe rotation, panel animations, accessibility, mobile navigation |
| 4 — Quality Assurance | 13–14 | Full automated test pass, visual verification, final corrections |

**Checkpoint rules**

- Within a checkpoint, complete the tasks in dependency order. Run the relevant tests as each task is finished instead of saving testing for Checkpoint 4.
- At the end of each checkpoint, stop and report: what was implemented, which tests were run and their results, known limitations or unresolved issues, and how the user can verify the result manually.
- Do not start the next checkpoint until the user explicitly approves.

**Git rules**

- Use the existing branch `feature/fiskekartan-mvp`. Do not create another branch.
- Never reset, force-push, stash, or overwrite existing work, and never delete or regenerate `docs/` or `.kiro/`.
- At the end of a checkpoint, propose a commit that stages specific files by name. Commit only after the user approves. Do not push unless the user asks.

**Testing note:** MapLibre GL JS needs WebGL, which jsdom does not provide. Unit and property-based tests use a shared `maplibre-gl` mock. Real rendering, projection blending and label behaviour are checked manually in a browser.

## Tasks

- [x] 1. Project scaffold (Checkpoint 1)
  - [x] 1.1 Confirm the existing repository and branch
    - Run `git branch --show-current` and confirm the output is `feature/fiskekartan-mvp`; if it is not, stop and ask the user
    - Run `git status` and record any uncommitted changes; do not stash, reset or discard them
    - Do not create a new branch
    - _Requirements: all — this branch hosts all feature work_
  - [x] 1.2 Scaffold the React + TypeScript + Vite project without overwriting existing files
    - Generate the Vite `react-ts` template in a temporary folder outside the repository (for example `$env:TEMP\fiskekartan-scaffold`)
    - Copy only the generated project files (`package.json`, `index.html`, `vite.config.ts`, `tsconfig*.json`, `.oxlintrc.json`, `src/`, `public/`) into the repository root; never use Vite's option to remove existing files
    - Merge the template's `.gitignore` entries into the existing `.gitignore` instead of replacing it
    - Run `git status` and confirm that `docs/`, `.kiro/` and the existing `.gitignore` entries are unchanged
    - _Requirements: all — project foundation_
  - [x] 1.3 Install runtime dependencies
    - Run `npm install maplibre-gl@^6.18.0 react react-dom` (MapLibre v6 is ES-module-only and requires WebGL2)
    - Confirm the packages appear under `dependencies` in `package.json`
    - _Requirements: 1, 2, 5, 6, 7_
  - [x] 1.4 Install and configure the test toolchain
    - Run `npm install -D vitest jsdom @testing-library/react @testing-library/user-event fast-check @vitest/coverage-v8`
    - Configure Vitest in `vite.config.ts` with `environment: 'jsdom'`
    - Add a shared `maplibre-gl` mock (for example `src/test/maplibreMock.ts`) used by component tests
    - Add the npm script `"test": "vitest --run"` and confirm `npm test` runs with zero tests and no errors
    - _Requirements: all — test toolchain_
  - [x] 1.5 Create the folder structure
    - Create `src/components/`, `src/config/`, `src/hooks/`, `src/map/`, `src/test/` and `public/map-styles/`
    - Add a `.gitkeep` file to any folder that is still empty
    - _Requirements: all_
  - [x] 1.6 Configure TypeScript strict mode and linting
    - Set `"strict": true` in the TypeScript configs
    - Use the template's oxlint configuration (`.oxlintrc.json`, React and TypeScript plugins) through `npm run lint`
    - Run `npx tsc -b` and `npm run lint` with no errors
    - _Requirements: all_

- [x] 2. Zoom constants and configuration (Checkpoint 1)
  - [x] 2.1 Create `src/config/mapConstants.ts`
    - Export `MAP_MIN_ZOOM = 1`, `MAP_MAX_ZOOM = 18`, `UI_PANEL_THRESHOLD = 3`, `PROJECTION_TRANSITION_START = 5`, `PROJECTION_TRANSITION_END = 7` (values revised in task 15.1)
    - Export `CONTINENT_LABEL_MIN_ZOOM = MAP_MIN_ZOOM` and `DETAIL_LABEL_MIN_ZOOM = PROJECTION_TRANSITION_END`, plus the label hierarchy, city tier, colour and edge-fade constants described in task 15.1
    - Export the `ContinentPreset` interface `{ label: string; center: [number, number]; zoom: number; labelAnchor?: [number, number] }`
    - Export `CONTINENT_PRESETS` with seven entries in this order: Europe, Asia, Africa, North America, South America, Oceania, Antarctica, each at zoom 3
    - _Requirements: 2 AC-6, 5 AC-1, 6 AC-7, 6 AC-8, 6 AC-10, 7 AC-7_
  - [x] 2.2 Write unit tests for the constants and presets
    - Assert the ordering `MAP_MIN_ZOOM < UI_PANEL_THRESHOLD < PROJECTION_TRANSITION_START < PROJECTION_TRANSITION_END < MAP_MAX_ZOOM`
    - For each preset assert `zoom >= MAP_MIN_ZOOM`, `zoom <= UI_PANEL_THRESHOLD`, longitude in [-180, 180] and latitude in [-90, 90]
    - Run `npm test` and confirm the tests pass
    - _Requirements: 2 AC-6_
  - [x] 2.3 Write the property-based test for continent preset zoom bounds
    - **Property 3: All continent presets stay within globe zoom range**
    - Use fast-check to draw presets from `CONTINENT_PRESETS` and assert `preset.zoom >= MAP_MIN_ZOOM && preset.zoom <= UI_PANEL_THRESHOLD`
    - **Validates: Requirement 2 AC-6**
    - _Requirements: 2 AC-6_

- [x] 3. MapLibre map instance and MapContext (Checkpoint 1)
  - [x] 3.1 Create `src/components/MapLibreContainer.tsx`
    - Create the `maplibregl.Map` in a `useEffect` on mount, store it in a `useRef`, and remove it on unmount
    - Accept `styleUrl`, `initialCenter` and `initialZoom` props; until Phase 6, use the public OpenFreeMap Liberty style URL with globe projection set on `style.load`
    - Call `map.setMinZoom(MAP_MIN_ZOOM)` and `map.setMaxZoom(MAP_MAX_ZOOM)` on the `load` event
    - Position the container `fixed`, `inset: 0`, `z-index: 1`, with a transparent canvas background
    - Use ES module named imports from `maplibre-gl` and import `maplibre-gl/dist/maplibre-gl.css`; create `src/map/maplibreSetup.ts` that calls `setWorkerUrl()` with the worker URL from `maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url`, and import it before the first map is created
    - Wrap the `Map` constructor in `try/catch`: on `GPUInitializationError` show the WebGL2 message from design.md instead of the map; show a generic message for any other error; never leave a blank screen
    - _Requirements: 1 AC-1, 5 AC-1, 6 AC-1, 6 AC-12, 7 AC-7_
  - [x] 3.2 Implement MapContext and the zoom listener
    - Create `src/components/MapContext.ts` exporting `{ map: maplibregl.Map | null; mapView: boolean }`
    - Register a `zoom` listener that sets `mapView = map.getZoom() >= UI_PANEL_THRESHOLD`
    - Provide the value through `MapContext.Provider`; render the container from `App.tsx`
    - _Requirements: 5 AC-1, 5 AC-3, 5 AC-4, 5 AC-6_
  - [x] 3.3 Write the property-based test for mapView correctness
    - **Property 1: mapView state matches zoom threshold**
    - Generate zoom sequences in `[MAP_MIN_ZOOM, MAP_MAX_ZOOM]` with fast-check, replay them through the listener, and assert `mapView === (lastZoom >= UI_PANEL_THRESHOLD)`
    - **Validates: Requirements 5 AC-1, 5 AC-2, 5 AC-6**
    - _Requirements: 5 AC-1, 5 AC-2, 5 AC-6_
  - [x] 3.4 Write the property-based test for threshold crossings
    - **Property 2: Panel transition is strictly reversible**
    - Generate sequences that cross `UI_PANEL_THRESHOLD` several times and assert `mapView` is correct after every event, with no event dropped or processed twice
    - **Validates: Requirements 5 AC-4, 5 AC-6**
    - _Requirements: 5 AC-4, 5 AC-6_
  - [x] 3.5 Write the example test for zoom bounds after load
    - **Property 6: Zoom bounds enforced at initialisation**
    - Using the shared mock, assert `setMinZoom(1)` and `setMaxZoom(18)` are each called once after `load`
    - Also assert that when the mocked `Map` constructor throws `GPUInitializationError`, the WebGL2 message is shown and no map instance is stored
    - **Validates: Requirement 7 AC-7**
    - _Requirements: 6 AC-12, 7 AC-7_
  - [x] 3.6 Checkpoint 1 review — stop for approval
    - Run `npm test`, `npx tsc -b` and `npm run lint`; record the results
    - Report: what was implemented, test results, known limitations, and manual verification steps (the user runs `npm run dev` in their own terminal and checks that a rotatable globe loads and that zooming works)
    - Propose a commit of the new files; wait for the user's approval before starting Phase 4
    - _Requirements: all Checkpoint 1 tasks_

- [x] 4. BackgroundScene — underwater environment (Checkpoint 2)
  - [x] 4.1 Create `src/hooks/useReducedMotion.ts`
    - Wrap `window.matchMedia('(prefers-reduced-motion: reduce)')` and update when the OS setting changes during a session
    - Accept an optional `inAppOverride?: boolean` that takes precedence when set (for the later Options feature)
    - _Requirements: 2 AC-3, 3 AC-5, 8 AC-1, 8 AC-3_
  - [x] 4.2 Create `src/components/BackgroundScene.tsx` with the CSS gradient
    - Position `fixed`, `inset: 0`, `z-index: 0`, `pointer-events: none`
    - Apply a gradient from deep navy (`#050d1a`) to deep teal (`#0a2a3a`), matching `01_world_map_startmenu_globe.png`
    - Accept a `reducedMotion: boolean` prop
    - _Requirements: 3 AC-1_
  - [x] 4.3 Add the Canvas2D light rays
    - Draw a few soft green-teal rays from above the globe, animated gently with `requestAnimationFrame`
    - Cancel the animation loop and draw a static frame when `reducedMotion` is true
    - _Requirements: 3 AC-2, 3 AC-5, 8 AC-1_
  - [x] 4.4 Add the Canvas2D particles
    - Render sparse small bubbles or debris drifting slowly upward; make the count tunable and halve it below 768 px width
    - Stop all particle motion when `reducedMotion` is true
    - _Requirements: 3 AC-3, 3 AC-5, 8 AC-1_
  - [x] 4.5 Add the fish silhouettes
    - Render faint pike and perch silhouettes behind the globe with low opacity and `pointer-events: none`
    - Use simple SVG placeholders if final artwork is not yet available (open item in design.md)
    - Pause any silhouette animation when `reducedMotion` is true
    - _Requirements: 3 AC-4, 3 AC-5_
  - [x] 4.6 Write unit tests for reduced motion in BackgroundScene
    - With `reducedMotion={true}`, assert no animation frame loop is running and silhouettes are static
    - Test `useReducedMotion` with a mocked `matchMedia`, including a change event and `inAppOverride`
    - _Requirements: 3 AC-5, 8 AC-1, 8 AC-3_
  - [x] 4.7 Write the property-based test for reduced-motion toggles
    - **Property 4: Reduced motion disables animation**
    - Generate sequences of reduced-motion toggles; assert the Canvas2D loop is inactive whenever the final value is true
    - **Validates: Requirements 2 AC-3, 3 AC-5, 8 AC-1**
    - _Requirements: 2 AC-3, 3 AC-5, 8 AC-1_

- [x] 5. Sidebar and UI chrome (Checkpoint 2)
  - [x] 5.1 Create `src/components/Sidebar.tsx`
    - Apply `translateX(-100%)` when `mapView` is true, `400ms ease-in-out`, `will-change: transform`; use `transition: none` when `reducedMotion` is true
    - Render only on viewports 768 px or wider (mobile uses `MobileMenu` in Phase 12)
    - _Requirements: 4 AC-1, 4 AC-2, 4 AC-3, 5 AC-3, 5 AC-4, 8 AC-1_
  - [x] 5.2 Add the navigation items and disabled placeholders
    - Render World Map, Fish Compendium, My Profile and Options in that order, each focusable with an accessible name
    - Render Trophies and News as visually disabled, non-interactive elements: reduced opacity, no handlers, `aria-disabled="true"`, not focusable
    - _Requirements: 4 AC-3, 4 AC-4, 4 AC-5, 8 AC-4_
  - [x] 5.3 Add the bronze ornaments and wave motifs
    - Use CSS or inline SVG consistent with the approved restrained antique Greek wave style; keep them clear of navigation items; `pointer-events: none`
    - _Requirements: 4 AC-1, 4 AC-2_
  - [x] 5.4 Create `src/components/ContinentShortcut.tsx`
    - Render an accessible dropdown listing the seven presets in order, with an accessible name
    - On selection call `map.flyTo({ center, zoom, speed: 1.2 })`
    - _Requirements: 2 AC-6, 8 AC-4, 9 AC-3_
  - [x] 5.5 Write the unit test for Sidebar reversal
    - Toggle `mapView` true then false quickly; assert the transform matches the final value
    - _Requirements: 5 AC-6_
  - [x] 5.6 Write the property-based test for Sidebar visibility
    - **Property 2 (panel variant): Sidebar visibility is strictly reversible**
    - Generate `mapView` sequences and assert the Sidebar transform matches `mapView` after each update
    - **Validates: Requirements 5 AC-4, 5 AC-6**
    - _Requirements: 5 AC-4, 5 AC-6_

- [ ] 6. Map style and label bands (Checkpoint 2)
  - [x] 6.1 Save the Liberty style as the base style
    - Download `https://tiles.openfreemap.org/styles/liberty` to `public/map-styles/fiskekartan.json` and confirm it is valid JSON
    - _Requirements: 6 AC-3_
  - [x] 6.2 Customise colours in Maputnik
    - Land dark forest green (`#1a2e1a` range), water deep teal/blue (`#0a2a3a` range), roads muted grey, labels warm off-white (`#e8dfc8` range)
    - Compare against `docs/design/02_world_map_karlskrona_style.png`
    - Do not edit label zoom levels in Maputnik; those are applied in code (task 6.4)
    - _Requirements: 6 AC-3_
  - [x] 6.3 Add globe transparency and the projection expression to the style
    - Make the land background and water opaque at every zoom so the globe is solid (revised in the Checkpoint 2 redesign, P1; originally transparent below zoom 9)
    - Add `"projection": { "type": ["interpolate", ["linear"], ["zoom"], 5, "vertical-perspective", 7, "mercator"] }` (originally 9 to 11; revised in task 15.2)
    - _Requirements: 1 AC-3, 3 AC-1, 5 AC-2, 5 AC-5_
  - [x] 6.4 Implement `src/map/buildMapStyle.ts` and wire it in
    - For every other base symbol layer, set `minzoom` to `max(layer.minzoom ?? 0, DETAIL_LABEL_MIN_ZOOM)` (7) with a 0.5-zoom fade-in; remove `maxzoom` where it is at or below the new `minzoom`
    - Apply the country and city label hierarchy from task 15.3 (English country names, rank-based city tiers)
    - Add the GeoJSON source `continent-labels` built from `CONTINENT_PRESETS` (English names; `labelAnchor` or centre) and the symbol layer `continent-label` with `minzoom: CONTINENT_LABEL_MIN_ZOOM` (1), `maxzoom: CONTINENT_LABEL_MAX_ZOOM` (5)
    - Style continent labels subtly per design.md: Noto Sans Regular, upper case, wide letter spacing, warm off-white at about 60% opacity, dark-teal halo, fading out between zoom 3 and 5 while country names fade in; no interaction handlers
    - In `MapLibreContainer`, fetch `/map-styles/fiskekartan.json`, pass it through `buildMapStyle()`, and create the map with the result
    - _Requirements: 1 AC-2, 6 AC-7, 6 AC-8, 6 AC-9, 6 AC-10, 6 AC-11, 6 AC-13, 6 AC-14_
  - [x] 6.5 Write unit and property-based tests for `buildMapStyle()`
    - Unit: using a small Liberty-like fixture (including layers with `maxzoom` 8 and 9), assert every other base symbol layer has `minzoom >= 7`, low `maxzoom` values are removed, the country and city layers follow the hierarchy of task 15.3, and the continent source has seven English names
    - **Property 7: Label hierarchy zoom bands** (rewritten in task 15.3)
    - Generate random symbol layers with fast-check, run `buildMapStyle()`, sample zooms and assert: only `continent-label` from 1 to 3; continent plus country layers from 3 to 5; no `continent-label` from 5; only country and top city-tier layers from 5 to 7; every other base symbol layer visible at some zoom of 7 or more
    - **Validates: Requirements 6 AC-7, 6 AC-8, 6 AC-10, 6 AC-13**
    - _Requirements: 6 AC-7, 6 AC-8, 6 AC-10, 6 AC-13_
  - [ ] 6.6 Visual verification of the style and label bands *(manual)*
    - Zoom slowly from 1 to 14 and back: the globe flattens smoothly (zoom 5 to 7) with no blank frames or tile swaps
    - Label hierarchy: continent names from 1 to 3; country names fade in from 3 to 5; capitals and rank 1 to 3 cities from 5; rank 4 to 6 cities from 6; detailed labels fade in from 7 to 7.5; no flicker at any boundary
    - The owner reviewed the transition ranges and label layouts for Checkpoint 3 (see task 15); the remaining manual check covers the base style details
    - Tune continent label size and opacity, and base-style label density at zoom 7 and above, against the design references
    - _Requirements: 1 AC-2, 5 AC-2, 5 AC-5, 6 AC-3, 6 AC-7, 6 AC-8, 6 AC-9, 6 AC-10, 6 AC-11_
  - [ ] 6.7 Checkpoint 2 review — stop for approval
    - Run `npm test`, `npx tsc -b` and `npm run lint`; record the results
    - Report: what was implemented, test results, known limitations (for example placeholder fish artwork), and manual verification steps for the background, menus, globe appearance and label bands
    - Propose a commit; wait for the user's approval before starting Phase 7
    - _Requirements: all Checkpoint 2 tasks_

- [ ] 7. Map display and navigation controls (Checkpoint 3)
  - [ ] 7.1 Create `src/components/MapControls.tsx`
    - Mount MapLibre `NavigationControl` with the compass only; render custom `+` and `−` buttons wired to `zoomIn()` / `zoomOut()`
    - Render the search icon as visible but disabled and non-interactive (no panel, tooltip or coming-soon UI)
    - On viewports 768 px or wider, render the top-left Map_View menu icon (`aria-label="Open menu"`) opening Fish Compendium, My Profile and Options; on narrower viewports this is handled by `MobileMenu` (task 12.1)
    - _Requirements: 7 AC-7, 7 AC-15, 7 AC-16, 8 AC-4_
  - [ ] 7.2 Implement the compass behaviour
    - Muted at bearing 0°, more prominent when rotated; click calls `map.easeTo({ bearing: 0 })` without changing zoom or centre; `aria-label="Reset to north"`
    - _Requirements: 7 AC-8, 7 AC-9, 7 AC-10, 8 AC-4_
  - [ ] 7.3 Disable tilt and keep rotation gestures
    - Set `pitchWithRotate: false` and `touchPitch: false`; confirm right-click-drag and two-finger rotation change bearing only
    - _Requirements: 6 AC-1, 7 AC-5, 7 AC-6_
  - [ ] 7.4 Preserve geographic context through the Transition
    - Confirm the map centre and zoom are unchanged when `mapView` switches; add a mock-based test that the Transition never calls `jumpTo`, `flyTo` or `setCenter`
    - _Requirements: 6 AC-5_
  - [ ] 7.5 Confirm the tile loading behaviour *(partial manual)*
    - With network throttling in DevTools, confirm unloaded areas show a loading state and the globe has no white flash
    - _Requirements: 6 AC-6_
  - [ ] 7.6 Write the continent flyTo test
    - With the mock, assert each preset calls `flyTo` with its centre and zoom; confirm the real camera positions manually in the browser
    - _Requirements: 2 AC-6_

- [ ] 8. My Location control (Checkpoint 3)
  - [ ] 8.1 Create `src/components/MyLocationControl.tsx`
    - Export the `GeolocationState` union (`idle`, `loading`, `success`, `denied`, `unavailable`); place the button near the zoom controls with `aria-label="Go to my location"`
    - _Requirements: 7 AC-11_
  - [ ] 8.2 Implement the geolocation flow
    - Call `navigator.geolocation.getCurrentPosition()` only from the button's click handler
    - Success: `flyTo` the position at zoom 12. Denied: show "Location access was denied. Enable location permissions in your browser settings to use this feature." Unavailable or timeout: show "Your current location could not be determined." and leave the map unchanged
    - No retries and no background tracking
    - _Requirements: 7 AC-11, 7 AC-12, 7 AC-13, 7 AC-14_
  - [ ] 8.3 Write the example test that geolocation needs explicit activation
    - **Property 5: Geolocation is never called before explicit user activation**
    - Spy on `getCurrentPosition`; mount the app and simulate a Transition; assert no call; click the button; assert exactly one call
    - **Validates: Requirements 7 AC-11, 7 AC-14**
    - _Requirements: 7 AC-11, 7 AC-14_
  - [ ] 8.4 Write the example tests for the error states
    - Denied: state `denied`, message shown, no `flyTo`. Unavailable: state `unavailable`, message shown, no `flyTo`
    - _Requirements: 7 AC-12, 7 AC-13_

- [ ] 9. Globe auto-rotation (Checkpoint 3)
  - [ ] 9.1 Implement `src/hooks/useGlobeRotation.ts`
    - `IDLE_DELAY_MS = 10_000`; `scheduleRotation()` starts a fresh 10-second timer that sets `isIdleRotating = true` and calls `spinGlobe()`
    - `spinGlobe()` exits early when not idle-rotating, while the user is interacting, at zoom `>= UI_PANEL_THRESHOLD`, or under reduced motion; otherwise it shifts `center.lng` by 3° and calls `easeTo({ center, duration: 1000, easing: n => n })`
    - Chain with `map.on('moveend', spinGlobe)`; the chain never restarts the idle timer
    - _Requirements: 2 AC-3, 2 AC-4, 2 AC-5_
  - [ ] 9.2 Wire the interaction handlers
    - `mousedown`: stop rotation, clear the timer, `map.stop()`. `mouseup`, `dragend`, `touchend`: `scheduleRotation()`. `wheel`: stop rotation and `scheduleRotation()`. Continent `flyTo`: stop rotation and `scheduleRotation()` after it ends
    - Call `scheduleRotation()` once after the map loads; never call it under reduced motion
    - _Requirements: 2 AC-3, 2 AC-4, 2 AC-5, 8 AC-1_
  - [ ] 9.3 Write the unit test that interaction stops rotation
    - Fire `mousedown`, then `spinGlobe()`; assert `easeTo` is not called and `stop()` is called
    - _Requirements: 2 AC-4_
  - [ ] 9.4 Write the unit test for the 10-second idle delay
    - With fake timers: drag, then fire `moveend`; assert no `easeTo`; advance 9 999 ms, still none; advance 1 ms, `easeTo` is called
    - _Requirements: 2 AC-3, 2 AC-5_
  - [ ] 9.5 Write the property-based test for rotation guards
    - **Property 4 (rotation variant): Reduced motion disables auto-rotation**
    - Generate interleaved interaction, `moveend`, timer and reduced-motion events; assert `easeTo` is never called while reduced motion is active or `isIdleRotating` is false
    - **Validates: Requirements 2 AC-3, 8 AC-1**
    - _Requirements: 2 AC-3, 8 AC-1_

- [ ] 10. Globe-to-map UI panel transition (Checkpoint 3)
  - [ ] 10.1 Wire the panel slide animations
    - Pass `mapView` to `Sidebar` and a `RightPanels` component holding the Trophies and News placeholders on desktop; `RightPanels` uses `translateX(100%)` in Map_View, `400ms ease-in-out`, `will-change: transform`, and `transition: none` under reduced motion
    - _Requirements: 4 AC-4, 4 AC-5, 5 AC-3, 5 AC-4, 8 AC-1_
  - [ ] 10.2 Verify mid-transition reversal *(partial manual)*
    - Add a unit assertion that rapid `mapView` toggles leave both panels consistent; confirm in the browser that reversing mid-slide continues from the current position
    - _Requirements: 5 AC-6_
  - [ ] 10.3 Visual verification of panel and projection coordination *(manual)*
    - Zoom from 1 past 7: panels slide out at zoom 3 while the globe is still spherical, the projection blends from 5 to 7, and the two never overlap
    - _Requirements: 5 AC-2, 5 AC-3, 5 AC-5_

- [ ] 11. Accessibility (Checkpoint 3)
  - [ ] 11.1 Wire reduced motion and accessible names everywhere
    - Confirm `BackgroundScene`, `Sidebar`, `RightPanels`, `MobileMenu` and `useGlobeRotation` all use `useReducedMotion()`
    - Confirm every interactive control has an accessible name: navigation items, zoom buttons, compass, My Location, menu buttons, continent dropdown
    - _Requirements: 8 AC-1, 8 AC-2, 8 AC-3, 8 AC-4_
  - [ ] 11.2 Write the keyboard operability test
    - With `@testing-library/user-event`, Tab through the Main_Menu controls and assert focus order and Enter/Space activation; assert Trophies and News are not focusable
    - _Requirements: 4 AC-4, 8 AC-4_

- [ ] 12. Responsive layout and mobile navigation (Checkpoint 3)
  - [ ] 12.1 Create `src/components/MobileMenu.tsx`
    - Below 768 px, render one top-left hamburger button, collapsed by default, with `aria-label="Open navigation menu"`, `aria-expanded`, `aria-controls` and a tap area of at least 44 × 44 px
    - Main_Menu: the open overlay contains the four navigation items, the `ContinentShortcut` dropdown, and the disabled Trophies and News placeholders
    - Map_View: the same button opens Fish Compendium, My Profile and Options
    - Close on a second press or Escape and return focus to the button
    - _Requirements: 4 AC-3, 4 AC-4, 4 AC-5, 7 AC-15, 9 AC-1, 9 AC-3, 9 AC-5, 9 AC-6, 9 AC-7_
  - [ ] 12.2 Apply responsive sizing and touch targets
    - Make the continent dropdown and all controls usable on mobile; every interactive control has a tap area of at least 44 × 44 px
    - _Requirements: 9 AC-3, 9 AC-4_
  - [ ] 12.3 Remove horizontal overflow at 375 px
    - Check at 375 px width in DevTools that nothing scrolls horizontally and the globe stays dominant
    - _Requirements: 9 AC-1, 9 AC-4_
  - [ ] 12.4 Write unit tests for MobileMenu
    - Assert: collapsed on first render; `aria-expanded` toggles; Escape closes and returns focus; placeholders are non-interactive; Map_View shows the map menu items
    - _Requirements: 9 AC-5, 9 AC-6, 9 AC-7_
  - [ ] 12.5 Checkpoint 3 review — stop for approval
    - Run `npm test`, `npx tsc -b` and `npm run lint`; record the results
    - Report: what was implemented, test results, known limitations, and manual verification steps for controls, geolocation, rotation, panel animations, keyboard use and mobile navigation
    - Propose a commit; wait for the user's approval before starting Phase 13
    - _Requirements: all Checkpoint 3 tasks_

- [ ] 13. Automated test pass (Checkpoint 4)
  - [ ] 13.1 Run the full automated checks
    - Run `npm test` with coverage, `npx tsc -b` and `npm run lint`; record results and coverage
    - _Requirements: all_
  - [ ] 13.2 Fix any failures
    - Correct failing tests or code and re-run until all checks pass; report anything that cannot be fixed
    - _Requirements: all_

- [ ] 14. End-to-end visual verification (Checkpoint 4, manual)
  - [ ] 14.1 Full zoom sweep in both directions
    - Zoom slowly 1 → 14 and 14 → 1: seamless projection blend, continuous tiles, no white flash
    - _Requirements: 5 AC-2, 5 AC-4, 5 AC-5, 6 AC-1, 6 AC-3_
  - [ ] 14.2 Rapid reversal mid-blend
    - Zoom to about 10, then immediately back out: no stuck state or crash; the globe reforms
    - _Requirements: 5 AC-6_
  - [ ] 14.3 Label bands
    - Continent names only from 1.0 to 2.9, fading out near the globe edge; country names fade in from 3.0 to 5.0; capitals and rank 1 to 3 cities from 5.0; rank 4 to 6 cities from 6.0; detailed labels fade in from 7.0 to 7.5 without continent names; no flicker when crossing 3, 5, 6 or 7 in either direction
    - _Requirements: 1 AC-2, 6 AC-7, 6 AC-8, 6 AC-9, 6 AC-10, 6 AC-11, 6 AC-13, 6 AC-14_
  - [ ] 14.4 Mobile emulation
    - At 375 × 667: hamburger collapsed on load and opens/closes correctly; smooth pinch-zoom Transition; single-finger pan and two-finger rotation work
    - _Requirements: 7 AC-2, 7 AC-4, 7 AC-6, 9 AC-2, 9 AC-4, 9 AC-5, 9 AC-6, 9 AC-7_
  - [ ] 14.5 Slow network
    - With Slow 3G throttling, unloaded areas show a loading state and no white flash appears
    - _Requirements: 6 AC-6_
  - [ ] 14.6 Capture regression screenshots
    - At 1280 × 800 and 375 × 667, capture zoom levels 1, 3, 5, 6, 7, 10, 11 and 13 into `docs/regression/`
    - _Requirements: 5 AC-2, 6 AC-3_
  - [ ] 14.7 Checkpoint 4 final review — stop
    - Report: final state, all test results, visual verification results, remaining limitations, and how the user can verify the result
    - Propose a final commit; wait for the user's approval
    - _Requirements: all_

- [x] 15. Checkpoint 3 map review revisions (owner-approved, already implemented)
  - [x] 15.1 Update the zoom constants and the panel threshold
    - In `src/config/mapConstants.ts`: `UI_PANEL_THRESHOLD = 3` (was 5), `PROJECTION_TRANSITION_START = 5`, `PROJECTION_TRANSITION_END = 7`, `DETAIL_LABEL_MIN_ZOOM = PROJECTION_TRANSITION_END` (7), `CONTINENT_LABEL_MIN_ZOOM = MAP_MIN_ZOOM`, `COUNTRY_LABEL_FADE_START = 3`, `COUNTRY_LABEL_FADE_END = 5`, `CONTINENT_LABEL_MAX_ZOOM = 5`, `COUNTRY_LABEL_MIN_ZOOM` (3, 4, 5), city tier constants (zoom 5 and 6, rank 3 and 6), `LABEL_FADE_SPAN = 0.5`, `MAP_COLOR_TRANSITION_START = 10`, `TERRAIN_TEXTURE_MIN_ZOOM = 11`, and the continent edge fade distances 50 and 70
    - Relax the preset zoom rule to `MAP_MIN_ZOOM <= zoom <= UI_PANEL_THRESHOLD`; presets stay at zoom 3 and open Map_View directly; move the continent `labelAnchor` values toward geographic centres (Europe at `[19, 56]`)
    - Panel animation, inert and `aria-hidden` behaviour and reversal are unchanged
    - _Requirements: 2 AC-6, 5 AC-1, 6 AC-7, 6 AC-8, 6 AC-10, 6 AC-14_
  - [x] 15.2 Set the projection expression in the style JSON to zoom 5 to 7
    - In `public/map-styles/fiskekartan.json` use `["interpolate", ["linear"], ["zoom"], 5, "vertical-perspective", 7, "mercator"]`
    - _Requirements: 5 AC-2, 5 AC-5_
  - [x] 15.3 Implement the label hierarchy in `buildMapStyle()`
    - Country layers `label_country_1/2/3` start at zoom 3, 4 and 5 with `maxzoom` removed, one English name (`name:en`, `name_en`, `name`), `symbol-sort-key` from `rank`, and a 3-to-5 opacity fade-in
    - Split `label_city` into rank tiers (rank <= 3 from zoom 5, rank 4 to 6 from zoom 6, rank above 6 from zoom 7) and start `label_city_capital` at zoom 5; each tier fades in over 0.5 zoom
    - All other base symbol layers start at `max(own minzoom, 7)` with a 0.5-zoom text and icon fade-in; the `continent-label` layer runs from zoom 1 to 5 and fades out from 3 to 5
    - Rewrite Property 7 (label hierarchy zoom bands) in the tests
    - _Requirements: 6 AC-7, 6 AC-8, 6 AC-10, 6 AC-11, 6 AC-13_
  - [x] 15.4 Implement the continent label edge fade
    - Create `src/map/continentLabelLimbFade.ts` with `angularDistance`, `limbVisibility` (1 within 50 degrees, 0 at 70 degrees), `continentVisibility` and `attachContinentLabelLimbFade(map)`, which updates the `vis` property of the `continent-labels` source at most once per animation frame on `move` and `styledata`
    - Attach it in `MapLibreContainer` when the map is created and detach it on unmount (`getSource` added to the maplibre test mock)
    - Cover it with the unit tests in `continentLabelLimbFade.test.ts`
    - _Requirements: 6 AC-9, 6 AC-14_
  - [x] 15.5 Separate colours, textures and labels in `mapTheme.ts`
    - The detail colour palette blends from `MAP_COLOR_TRANSITION_START` (10) to 11 through `detailColor()`; terrain texture layers start at `TERRAIN_TEXTURE_MIN_ZOOM` (11); neither depends on `DETAIL_LABEL_MIN_ZOOM` any longer
    - _Requirements: 6 AC-3_
  - [x] 15.6 Update the automated tests and run all checks
    - Update the unit and property tests that assert the old values (constants, presets, `buildMapStyle`, `mapTheme`, panel threshold)
    - Results: 124 tests in 29 files pass; `npx tsc -b`, `npm run lint` and the production build pass
    - _Requirements: all tasks in this group_

## Notes

- Each checkpoint ends with a review task (3.6, 6.7, 12.5, 14.7). Do not continue past one without the user's approval.
- Tests are part of each checkpoint and are run as tasks finish, not only in Checkpoint 4.
- Manual tasks (6.6, 7.5, 10.2, 10.3, Phase 14) need browser inspection. The user runs `npm run dev` in their own terminal; the agent does not start long-running servers.
- Out of scope: Fish Compendium content, authentication, Pin Creator, favourites, search and water-proximity validation.
- Property tests reference the named correctness properties in design.md.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["1.3", "1.4", "1.5"] },
    { "id": 3, "tasks": ["1.6", "2.1"] },
    { "id": 4, "tasks": ["2.2", "2.3", "3.1"] },
    { "id": 5, "tasks": ["3.2"] },
    { "id": 6, "tasks": ["3.3", "3.4", "3.5"] },
    { "id": 7, "tasks": ["3.6"] },
    { "id": 8, "tasks": ["4.1", "4.2", "5.1", "6.1"] },
    { "id": 9, "tasks": ["4.3", "4.4", "4.5", "5.2", "5.3", "5.4", "6.2"] },
    { "id": 10, "tasks": ["4.6", "4.7", "5.5", "5.6", "6.3"] },
    { "id": 11, "tasks": ["6.4"] },
    { "id": 12, "tasks": ["6.5"] },
    { "id": 13, "tasks": ["6.6"] },
    { "id": 14, "tasks": ["6.7"] },
    { "id": 15, "tasks": ["7.1", "7.3", "8.1", "9.1", "10.1"] },
    { "id": 16, "tasks": ["7.2", "7.4", "7.5", "8.2", "9.2", "10.2"] },
    { "id": 17, "tasks": ["7.6", "8.3", "8.4", "9.3", "9.4", "9.5", "10.3"] },
    { "id": 18, "tasks": ["11.1", "12.1"] },
    { "id": 19, "tasks": ["11.2", "12.2", "12.3"] },
    { "id": 20, "tasks": ["12.4"] },
    { "id": 21, "tasks": ["12.5"] },
    { "id": 22, "tasks": ["13.1"] },
    { "id": 23, "tasks": ["13.2"] },
    { "id": 24, "tasks": ["14.1", "14.2", "14.3", "14.4", "14.5", "14.6"] },
    { "id": 25, "tasks": ["14.7"] },
    { "id": 26, "tasks": ["15.1", "15.2"] },
    { "id": 27, "tasks": ["15.3", "15.4", "15.5"] },
    { "id": 28, "tasks": ["15.6"] }
  ]
}
```
