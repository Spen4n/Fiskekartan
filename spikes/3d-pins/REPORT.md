# Spike S1: 20 real 3D pins on the map (report)

Isolated in `spikes/3d-pins/` (task 14). Not shipped: the production build only uses `index.html`, and nothing in `src/` imports the spike. Three.js 0.187.0 was installed with owner approval (task 13). The decision about the production approach belongs to the owner (task 15).

## Setup

- Page: `http://localhost:5173/spikes/3d-pins/index.html?mode=A|B|none` (dev server), "Run all scenarios" or `&auto=1`.
- Map: the real Fiskekartan style (`buildMapStyle` + archipelago theme), MapLibre 6.18.0, built without changing `world-map-foundation` code.
- Pins: 20 synthetic pins in the Stockholm archipelago, 1 to 3 shapes each, seeded random designs. About 30 % have a padlock and 40 % a flame placeholder.
- Shared resources: 9 shared geometries (one per shape kind; padlock and flame reuse them), 32 of at most 48 palette materials, 1 texture. Each pin is drawn as real meshes with lighting.
- Pins are shown only at `zoom >= PROJECTION_TRANSITION_END` (7), switched on the same `zoom` event.
- Machine: Windows 11 laptop, Chrome via DevTools, viewport 1540 x 732 CSS px, device pixel ratio 1.25.
- Scenarios: idle 3 s; pan; zoom 8.5 to 14 to 7.2; fast reversals (8 x 6.9/7.1 and 4 x 9/12); transition 8.5 to 4 to 9; rotation 0 to 359 degrees; tilt 0 to 60 degrees (spike only).

## Approaches as built

- **A, MapLibre custom layer.** Three.js renders into MapLibre's own WebGL context inside a custom layer, so it draws in the same frame as the map.
  - **PV-4 result:** in MapLibre 6, `render(gl, args)` receives `args.defaultProjectionData.mainMatrix`, which maps MercatorCoordinate (0..1) to clip space and replaces the removed `map.transform`. `args.modelViewProjectionMatrix` is not in MercatorCoordinate units; using it put pins about 160,000 px off.
  - **Finding:** drawing the pins in the map's 3D world space does not work at pitch 0, which is the only pitch in v1. A pin that leans towards the viewer goes below the ground plane and is clipped. Lifting it above the plane makes the perspective camera shift it sideways, by about 10 px at the screen edge for a 40 px pin.
  - **Built variant:** the anchor is projected with `mainMatrix`, and the pins are drawn with an orthographic camera in screen space, still inside the custom layer.
  - **Integration notes:** Three.js must not call `setPixelRatio` or `setSize` on MapLibre's canvas, because it resizes the map. After rendering, the GL state and viewport must be restored, or the map is drawn in the wrong viewport. Both are handled in `approachA.ts`.
- **B, overlay canvas.** A separate transparent Three.js canvas sits above the map, and pins are placed with `map.project()` in MapLibre's `render` event. That event fires in the frame in which the map draws.

## Results

Frame times come from an in-page `requestAnimationFrame` meter. "Map only" is the same page without pins. All runs with a warm tile cache, except the note below.

### Desktop, no throttling

| Scenario | Map only FPS / p95 ms | A FPS / p95 ms | B FPS / p95 ms |
|---|---|---|---|
| idle | 60 / 16.9 | 60 / 16.8 | 60 / 16.9 |
| pan | 60 / 17.0 | 59.8 / 17.0 | 59.5 / 17.0 |
| zoom 8.5 to 14 to 7.2 | 56.9 / 16.9 | 56.6 / 16.9 | 57.0 / 16.9 |
| fast reversals | 57.9 / 16.8 | 57.4 / 16.9 | 58.3 / 16.8 |
| transition to the globe and back | 50.4 / 33.3 | 54.8 / 33.3 | 56.6 / 33.1 |
| rotation | 60 / 16.9 | 60 / 17.0 | 60 / 16.9 |
| tilt 0 to 60 degrees | 60 / 16.9 | 60 / 17.0 | 59.5 / 16.9 |

- **Draw calls for the pins:** 37 to 64 per frame with all 20 pins in view, and fewer when pins are off-screen. One draw call per mesh. Triangles per frame are 740 to 4,444.
- **Memory:** 9 geometries and 1 texture on the GPU. JS heap readings across page loads were not comparable (the same browser process kept growing), so no heap difference between A and B is claimed.
- **Cold tile cache:** the first run of each page had single frames of 1.8 s during fast reversals, with or without pins. They come from tile loading, not from the pins. The warm runs above have a worst frame of about 100 ms in both the map-only and the pin runs.

### 4x CPU throttling (DevTools, a proxy for a mid-range phone)

| Scenario | Map only FPS | A FPS | B FPS |
|---|---|---|---|
| idle | 59.6 | 59.6 | 59.0 |
| pan | 23.4 | 18.4 | 19.5 |
| zoom | 7.9 | 7.4 | 6.0 |
| fast reversals | 6.4 | 5.8 | 5.8 |
| transition | 9.9 | 8.8 | 7.6 |
| rotation | 22.7 | 17.9 | 18.7 |
| tilt | 19.4 | 16.8 | 16.9 |

## Targets

| Target | Result |
|---|---|
| About 55 to 60 FPS on desktop | Met by A and B, the same as the map alone. The transition scenario includes the globe, where pins are hidden. |
| At least 30 FPS on mobile (4x throttling) | **Not met, and not met by the map alone either.** Panning reaches about 23 FPS without pins and about 18 to 20 FPS with pins. The bottleneck is the base map (style and archipelago theme) under CPU throttling, not the pins. The pins cost about 15 to 20 % extra. A real phone has a GPU and is usually faster than this proxy; it was not measured here. |
| Placement error at most 1 px | Met: 0 px for A and B at 4 views (zoom 8.5, 11 and 13, bearing 0 and 45 degrees). |
| No visible jumps | No jumps seen in screenshots or measurements. Both approaches draw in MapLibre's frame. |

## PV-10: pins only on the flat map

- **Mercator check:** at zoom 7 the projection's transition state is 0, so the map is fully mercator. At 6.9 it is above 0.
- **Visibility:** over all runs, including 8 fast reversals between 6.9 and 7.1, 0 frames drew pins below zoom 7 and 0 frames drew pins while the projection was still blending.
- **Switching:** pins switched on and off 19 times per run on the same `zoom` event.
- **No globe check needed:** no back-of-globe check is needed because pins are never drawn on the globe.

## Comparison

| | A, custom layer | B, overlay canvas |
|---|---|---|
| Performance | Same as B within measurement noise | Same as A within measurement noise |
| Placement and sync | Exact, drawn in the map's frame | Exact, drawn in the map's `render` event |
| Integration risk | Higher. It shares GL state with MapLibre: canvas size, viewport and state must be restored, and a MapLibre upgrade can break it, as `map.transform` and `modelViewProjectionMatrix` show | Lower. A separate canvas and context, and only `map.project()` and the `render` event are used |
| Map labels | Pins can sit under or over map layers (layer order) | Pins are always above all map content, including labels |
| Resources | One WebGL context | Two WebGL contexts |
| Pointer events | Needs own hit testing | Needs own hit testing (canvas has `pointer-events: none`) |

## Recommendation (for the owner to decide)

Both approaches meet the desktop targets and draw real 3D pins with exact placement. Neither changes the mobile result, which is limited by the base map.

I recommend **B, the overlay canvas**:
- It performs the same as A.
- It is isolated from MapLibre's internal GL state, which A had to work around twice in this spike.
- Its only cost is a second WebGL context and pins always drawn above map labels.

Choose A instead if pins must sit between map layers. Pre-rendered icons are not needed and are not proposed.

## Open points

1. **Mobile performance of the base map** is below 30 FPS under 4x CPU throttling, also without pins. Run the page on a real phone to confirm. The local dev server is reachable on the Wi-Fi with `npm run dev -- --host`, since the firewall rule only blocks ports 54321 to 54324. If a real phone is also below target, the map style belongs to `world-map-foundation` and needs a separate decision.
2. **The flame and padlock are placeholders** (cone, cube and torus). The final look is Pin Creator work.
3. **Pins in this spike are not clickable.** Hit testing is planned for the production renderer.
## Owner decision (task 15)

- **Chosen approach: B, a separate Three.js canvas above MapLibre**, for Fiskekartan v1.
- **Real phone:** the owner measured about 58 FPS during movement on a Samsung Galaxy S22, with very similar results for A, B and the map without pins. That replaces the 4x CPU throttling proxy as the mobile result, and there is no performance reason to choose the more complex approach A.
- **Production requirements for B:**
  - clicks and taps on 3D pins work
  - the canvas does not block panning or zooming
  - pin positions stay in sync with the map
  - resizes and mobile layouts are handled
  - the limit of 20 visible pins and the zoom 7 limit are respected
- **Follow-up, no work now:** single long frames during fast zoom reversals (cold tile cache) are recorded for later. No larger map optimisation is needed now.
- **Appearance:** the S1 pin appearance is a technical test design only, not the final visual design.