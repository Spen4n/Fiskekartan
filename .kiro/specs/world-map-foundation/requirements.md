# Requirements Document

## Introduction

The World Map Foundation defines the entry point and primary navigation surface of Fiskekartan. It covers the interactive 3D globe main menu, its underwater-inspired visual environment, the seamless transition from the globe to a detailed 2D fishing map, and basic 2D map navigation controls. This feature establishes the visual and interactive foundation on which all other Fiskekartan features will be built.

**Source material:** `docs/Fiskekartan_kravspecifikation_v0_3.md` §§1, 3, 4, 17, 18; design references `docs/design/01_world_map_startmenu_globe.png`, `docs/design/02_world_map_karlskrona_style.png`

**In scope:** 3D globe main menu, underwater visual environment, left sidebar navigation, visual placeholders for Trophies and News, globe rotation and continent shortcuts, globe-to-2D-map transition, basic 2D map navigation controls, responsive layout, reduced-motion accessibility.

**Revision:** Zoom_Threshold, the projection transition range, the label hierarchy (Requirement 6 AC-7 to AC-14) and the continent shortcut zoom rule (Requirement 2 AC-6) were revised after the Checkpoint 3 map review (owner-approved). The owner compared projection transitions at zoom 9–11, 7–9, 6–8 and 5–7 and several label layouts in the browser.

**Explicitly out of scope:** User accounts and authentication, Fish Compendium content, pin creation/editing/clustering/deletion, Pin Creator, Favorites, Search functionality (Places and Fish Species search), water-proximity validation, Trophies and News functionality.

## Glossary

- **Application**: The Fiskekartan web application.
- **Globe**: The interactive 3D sphere rendered as the centrepiece of the main menu.
- **Globe_Scene**: The rendering context responsible for the globe and its background environment. The preferred implementation is MapLibre GL JS globe projection; a separate Three.js scene is a fallback only if MapLibre cannot satisfy the visual requirements.
- **Map**: The 2D interactive fishing map.
- **Map_View**: The application state in which the 2D map fills the screen.
- **Main_Menu**: The application state in which the globe and sidebar are visible.
- **Sidebar**: The left-side navigation panel visible in Main_Menu state.
- **Compass**: The directional indicator control visible in Map_View.
- **Continent_Shortcut**: A dropdown UI control that moves the camera to a preset region of the globe, labelled with English continent names.
- **Transition**: The animated change between Main_Menu state and Map_View state triggered by zooming past a defined threshold.
- **Zoom_Threshold**: The zoom level at which the Transition begins: the Sidebar and right panels slide out and the underwater background gives way to the dark map background. The approved design sets it to zoom 3 (revised from 5 after the Checkpoint 3 map review); it must remain configurable so it can be adjusted during development.
- **Projection_Transition**: The zoom range over which the projection blends from globe to flat map. The approved design sets it to zoom 5 to 7 (revised from 9 to 11); it must remain configurable.
- **Continent_Label_Zoom**: The lowest zoom at which continent names appear. The approved design sets it to zoom 1 (the minimum map zoom).
- **Detail_Label_Zoom**: The zoom level from which the base style's regular detailed map labels begin to fade in. It equals the end of the Projection_Transition, zoom 7 in the approved design (revised from 11); it must remain configurable.
- **Label_Hierarchy**: The ordered zoom bands of geographic labels: continent names, English country names, capitals and large cities by rank, then the base style's detailed labels (Requirement 6 AC-7 to AC-14).
- **City_Rank**: The importance rank (1 = most important) that the map tile data assigns to a city.
- **Mobile_Menu**: The navigation overlay opened by the hamburger menu button on viewports narrower than 768 px.

## Requirements

### Requirement 1: Globe Display

**User Story:** As an angler, I want to see an interactive 3D globe as the main menu centrepiece, so that the application feels like a premium, world-spanning fishing experience.

#### Acceptance Criteria

1. THE Application SHALL render the Globe as the central, dominant visual element of the Main_Menu.
2. WHILE the zoom level is below the Zoom_Threshold, THE Globe SHALL be presented in a clean state: no fishing pins, cluster indicators, or geographic text labels other than the continent names defined in Requirement 6 AC-8 SHALL be rendered on the Globe surface.
3. WHEN the Globe is rendered, THE Globe_Scene SHALL apply even, consistent illumination across the Globe surface such that all landmasses remain clearly readable. The lighting SHALL convey a sense of natural light from above consistent with the approved design reference `01_world_map_startmenu_globe.png`. No hemisphere shall render so dark that landmasses become indistinguishable.
4. THE Globe SHALL convey subtle three-dimensional depth through gentle shading and a soft specular highlight on the lit side, without producing a strongly contrasting dark hemisphere that would obscure landmass readability.

### Requirement 2: Globe Interaction

**User Story:** As an angler, I want to rotate the globe and use continent shortcuts, so that I can quickly orient myself and navigate to a fishing region of interest.

#### Acceptance Criteria

1. WHEN a user clicks and drags on the Globe (desktop), THE Globe_Scene SHALL rotate the Globe about both the horizontal and vertical axes in the direction of the drag.
2. WHEN a user touch-drags on the Globe (mobile/tablet), THE Globe_Scene SHALL rotate the Globe about both the horizontal and vertical axes in the direction of the touch gesture.
3. WHEN no pointer, touch, or scroll interaction with the Globe has occurred for 10 seconds, THE Globe_Scene SHALL begin slow, gentle automatic rotation about the Globe's vertical axis at a speed between 2 and 5 degrees per second, suitable for a calm underwater atmosphere. WHEN the user's `prefers-reduced-motion` media query is active or the in-app Reduced Motion setting is enabled, automatic rotation SHALL be disabled.
4. WHEN a user begins a pointer, touch, or scroll interaction with the Globe while automatic rotation is active, THE Globe_Scene SHALL stop automatic rotation promptly and smoothly, without perceptible delay.
5. WHEN 10 seconds have elapsed since the last pointer, touch, or scroll interaction with the Globe, and reduced motion is not active, THE Globe_Scene SHALL resume automatic rotation at the same slow, gentle speed.
6. WHEN a user opens the Continent_Shortcut dropdown and selects a continent, THE Globe_Scene SHALL animate the camera smoothly to the preset centre position and zoom level for the selected continent. Each preset zoom level SHALL be at least the minimum map zoom and at most the Zoom_Threshold; at the Zoom_Threshold the selection opens Map_View directly and the panels slide away (owner-approved). The dropdown SHALL list the following options in order: Europe, Asia, Africa, North America, South America, Oceania, Antarctica.
7. THE Globe_Scene SHALL NOT require landmasses on the Globe surface to be directly clickable as navigation targets in the initial version.

### Requirement 3: Visual Environment — Background

**User Story:** As an angler, I want an immersive underwater atmosphere behind the globe, so that the application communicates its fishing identity from the first screen.

#### Acceptance Criteria

1. THE Globe_Scene SHALL render a background that evokes a dark green and teal freshwater aquatic environment with a subtle sense of depth, consistent with the approved design reference `01_world_map_startmenu_globe.png`.
2. THE Globe_Scene SHALL render subtle green light rays emanating gently from above the Globe to simulate filtered underwater sunlight. The number, angle, and animation speed of the rays SHALL be guided by the approved design reference rather than fixed numerical bounds.
3. THE Globe_Scene SHALL render sparse ambient particles — small bubbles or floating debris — drifting slowly in the background to reinforce the underwater atmosphere. Particle density and drift speed SHALL be low enough that the particles do not distract from the Globe.
4. THE Globe_Scene SHALL render faint silhouettes of freshwater fish (pike and perch as reference species) behind the Globe as decorative, non-interactive elements. Their opacity SHALL be low enough that they remain atmospheric and do not compete with the Globe for visual attention. These silhouettes SHALL have no click, hover, tooltip, or navigation behaviour.
5. WHEN the user's `prefers-reduced-motion` media query is active, THE Globe_Scene SHALL render the background, light rays, particles, and fish silhouettes in a fully static state with all animations paused and no motion occurring.

### Requirement 4: Visual Identity and UI Chrome

**User Story:** As an angler, I want the main menu to have a coherent premium dark aquatic visual identity, so that the app feels distinctive and high-quality.

#### Acceptance Criteria

1. THE Application SHALL apply a colour palette using premium dark forest-green and deep-blue as dominant tones, with warm bronze/gold as the accent colour for interactive elements (buttons, icons, and decorative ornaments) and all other UI surfaces.
2. THE Sidebar SHALL display bronze ornaments and wave motifs consistent with the antique Greek wave ornament visual language, without covering or crowding navigable content areas.
3. WHILE the Application is in Main_Menu state on a viewport 768 px wide or wider, THE Sidebar SHALL display exactly the following navigation items in top-to-bottom order: World Map, Fish Compendium, My Profile, Options. On narrower viewports, the same navigation items in the same order SHALL be provided inside the Mobile_Menu defined in Requirement 9 AC-5 and AC-6.
4. WHILE the Application is in Main_Menu state, THE Application SHALL render Trophies and News as visually distinct placeholder elements that are non-interactive: they SHALL produce no navigation, state change, or user-facing feedback on any pointer or keyboard event, and SHALL have no click handler or routing target.
5. WHILE the Application is in Main_Menu state, THE Application SHALL render Trophies and News placeholder elements in a visually disabled style — distinguishable from the active navigation items in AC-3 through reduced opacity or an equivalent visual treatment indicating unavailability — so that users understand these areas are not yet functional.

### Requirement 5: Globe-to-Map Transition

**User Story:** As an angler, I want zooming in on the globe to flow seamlessly into the detailed fishing map, so that the experience feels like one continuous world rather than two separate screens.

#### Acceptance Criteria

1. WHEN a user zooms past the Zoom_Threshold on the Globe, THE Application SHALL begin the Transition from Main_Menu state to Map_View state.
2. THE Transition SHALL complete without a hard cut, loading screen, or jarring camera jump. Geographic content SHALL remain continuously visible and recognisable throughout the Transition. This is a strict visual requirement; implementation complexity does not justify weakening it.
3. WHEN the Transition begins in the zoom-in direction, THE Sidebar SHALL animate smoothly off-screen to the left and any right-side panels SHALL animate smoothly off-screen to the right.
4. WHEN a user zooms out past the Zoom_Threshold from Map_View, THE Application SHALL begin the reverse Transition: the Sidebar SHALL slide back in from the left and right-side panels SHALL slide back in from the right, restoring Main_Menu state. The reverse Transition SHALL be equally seamless.
5. THE Application SHALL ensure the projection change from 3D Globe to flat Map produces no blank, black, or placeholder frames, and that geographic features visible at the Zoom_Threshold remain positioned consistently before and after the projection change.
6. IF a user reverses the zoom direction before the Transition has completed, THE Application SHALL reverse the Transition animation from its current progress and restore the previous state without resetting to the start of the animation.

### Requirement 6: 2D Map Display

**User Story:** As an angler, I want the detailed fishing map to look stylised and geographically clear, so that I can identify my location and surrounding terrain at a glance.

#### Acceptance Criteria

1. THE Map SHALL render a top-down, non-tilted view in the initial version. Map tilt is explicitly deferred.
2. THE Map SHALL render towns, roads, water bodies, terrain, and coastlines.
3. THE Map SHALL apply a green/blue tonal colour scheme consistent with the game-inspired aesthetic shown in design reference `02_world_map_karlskrona_style.png`. The reference is an artistic guide, not a pixel-perfect rendering target.
4. WHEN the Main_Menu panels complete their hide animation after a Transition, THE Map SHALL fill the full application viewport with no visible gap or uncovered area.
5. WHEN the Map is first displayed after a Transition from the Globe, THE Map SHALL centre on the geographic location and zoom level that was in view on the Globe at the moment the Transition was triggered, preserving the user's navigation context.
6. WHILE map tile data is being fetched, THE Map SHALL display a loading indicator in place of any unloaded tile area.
7. WHILE the zoom level is below the Continent_Label_Zoom, THE Map SHALL NOT display any geographic text labels.
8. WHILE the zoom level is at or above the Continent_Label_Zoom and below the Zoom_Threshold, THE Map SHALL display continent names as the only geographic text labels and SHALL NOT display country, state, city, town, road, water-body, point-of-interest, or other geographic labels.
9. THE continent labels SHALL use the English names Europe, Asia, Africa, North America, South America, Oceania, and Antarctica, SHALL be styled subtly and consistently with the approved design reference `01_world_map_startmenu_globe.png` so that they do not compete with the map for attention, and SHALL have no click, hover, or navigation behaviour.
10. WHILE the zoom level is at or above the Detail_Label_Zoom, THE Map SHALL display the base style's regular detailed labels, including all remaining city, town, road, water-body, and local or multilingual name labels, and SHALL NOT display continent labels. THE detailed labels SHALL fade in over 0.5 zoom levels starting at the Detail_Label_Zoom; a detailed label layer whose own minimum zoom is higher SHALL keep that minimum zoom and fade in from there.
11. WHEN the zoom level crosses the Continent_Label_Zoom, the Zoom_Threshold, the Detail_Label_Zoom, or any other Label_Hierarchy boundary in either direction, THE label changes SHALL NOT introduce blank frames, flicker, or any interruption of the seamless Transition required by Requirement 5. THE Map SHALL show no detailed labels during the Projection_Transition, because the detailed labels start only when the map is flat.
12. IF the browser or device cannot initialise WebGL2, THEN THE Application SHALL display a clear English message, in place of the map, explaining that the map cannot be displayed and suggesting an up-to-date browser or turning on hardware acceleration, and SHALL NOT show a blank or frozen screen.
13. WHILE the zoom level is at or above the Zoom_Threshold and below the Detail_Label_Zoom, THE Map SHALL display the Label_Hierarchy bands in this order: from the Zoom_Threshold to zoom 5, continent names fade out while English country names fade in, with one English name per country and larger countries (rank 1) starting at zoom 3, rank 2 at zoom 4 and rank 3 and above at zoom 5; from zoom 5 to 6, country names, capitals, and cities of City_Rank 3 or better; from zoom 6 to the Detail_Label_Zoom, additionally cities of City_Rank 4 to 6. Each city tier SHALL fade in over 0.5 zoom levels from its start zoom, and labels SHALL be ordered by rank with collisions resolved by the map renderer.
14. WHILE a continent name is shown, THE Map SHALL fade that name out as its anchor approaches the visible edge of the Globe: fully visible within 50 degrees of great-circle distance from the view centre and invisible at 70 degrees. THE Map SHALL update this fade at most once per animation frame while the view moves. THE continent label anchors SHALL sit near the geographic centre of each continent, with the Europe anchor over the Baltic Sea so that the name does not cover the country name Poland.

### Requirement 7: 2D Map Navigation Controls

**User Story:** As an angler, I want familiar and responsive map navigation controls, so that I can pan, zoom, rotate, and orient myself quickly on the fishing map.

#### Acceptance Criteria

1. WHEN a user scrolls the mouse wheel forward over the Map (desktop), THE Map SHALL zoom in; WHEN a user scrolls the mouse wheel backward, THE Map SHALL zoom out.
2. WHEN a user performs a pinch-open gesture on the Map (touch), THE Map SHALL zoom in; WHEN a user performs a pinch-close gesture, THE Map SHALL zoom out.
3. WHEN a user clicks and drags on the Map (desktop), THE Map SHALL pan in the direction of the drag.
4. WHEN a user performs a single-finger drag on the Map (touch), THE Map SHALL pan in the direction of the drag.
5. WHEN a user right-clicks and drags on the Map (desktop), THE Map SHALL rotate in the direction of the drag without introducing map tilt.
6. WHEN a user performs a two-finger rotation gesture on the Map (touch), THE Map SHALL rotate in the direction of the gesture without introducing map tilt.
7. THE Map SHALL provide discrete zoom-in (+) and zoom-out (−) buttons as an alternative zoom mechanism. The Map SHALL enforce a maximum zoom level of 18. The minimum zoom level SHALL be configured to match the Zoom_Threshold so that zooming out beyond it initiates the reverse Transition to Main_Menu state.
8. WHILE the Map is oriented north-up (bearing 0°), THE Compass SHALL render in a visually muted state.
9. WHILE the Map is rotated away from north, THE Compass SHALL render in a more visually prominent state to indicate that the map is not north-aligned.
10. WHEN a user clicks the Compass, THE Map SHALL reset its bearing to 0° (north-up) without changing the map's zoom level or centre position.
11. THE Map_View SHALL provide a My Location control positioned near the zoom controls. THE Application SHALL NOT request or use the user's GPS position automatically on map load, on Transition, or at any other point. WHEN a user explicitly activates the My Location control, THE Application SHALL request browser Geolocation API permission if it has not already been granted, and SHALL then centre the Map on the user's current position.
12. IF the user denies browser Geolocation API permission, THE Application SHALL display a clear message explaining that location access was denied and that the My Location feature is unavailable, and SHALL NOT attempt to query the user's location again until the control is explicitly activated once more.
13. IF location retrieval succeeds but the returned position is unavailable or the accuracy is insufficient, THE Application SHALL display a clear message indicating that the current location could not be determined, and SHALL leave the map position unchanged.
14. THE Application SHALL NOT perform any background GPS tracking at any time.
15. WHILE in Map_View, THE Application SHALL display a menu icon in the top-left corner providing access to Fish Compendium, My Profile, and Options without requiring the user to zoom out to Main_Menu.
16. THE Map_View SHALL display a magnifying glass icon in the top-right corner as a placeholder for future search functionality. The icon SHALL be visible but non-interactive and SHALL NOT open any panel, tooltip, or coming-soon interface. Functional search behaviour is out of scope for this feature.

### Requirement 8: Accessibility and Reduced Motion

**User Story:** As an angler with motion sensitivity or accessibility needs, I want the application to respect my preferences, so that I can use it comfortably without disorientation.

#### Acceptance Criteria

1. WHEN the OS-level `prefers-reduced-motion: reduce` media query is active, THE Application SHALL remove all decorative animations, including globe auto-rotation, background particles, light rays, fish silhouettes, and panel slide transitions. This behaviour SHALL be available from the initial release.
2. WHEN reduced motion is active, THE Globe_Scene SHALL keep user-driven globe rotation (drag/touch) and zoom interactions fully functional.
3. THE Application SHALL provide an in-app Reduced Motion toggle in the Options settings. IF the in-app toggle has been explicitly set by the user, THE Application SHALL apply the in-app toggle value instead of the OS preference. This toggle may be implemented as part of the later Options feature; the OS-level `prefers-reduced-motion` behaviour specified in AC-1 is required from the start.
4. THE Application SHALL ensure all interactive controls (Sidebar navigation items, +/− zoom buttons, Compass, My Location control, menu icon, Continent_Shortcut dropdown) are reachable via Tab key and operable via Enter or Space key, and each control SHALL have a programmatically determinable accessible name via a visible label or aria-label attribute.

### Requirement 9: Responsive Layout

**User Story:** As an angler using a mobile device, I want the globe and map to work well on a small screen, so that I can use the app while outdoors.

#### Acceptance Criteria

1. THE Application SHALL adapt the Main_Menu globe layout to viewport widths between 375 px and 767 px such that the Globe remains the dominant visual element and navigation is provided through the Mobile_Menu without horizontal scrolling.
2. THE Map_View SHALL support touch gestures (pinch-to-zoom, single-finger pan, two-finger rotation) as the primary interactions on touch devices.
3. THE Continent_Shortcut dropdown SHALL be available on both desktop and mobile. On viewports narrower than 768 px it SHALL be located inside the Mobile_Menu, and its size and placement SHALL adapt responsively to the available viewport.
4. THE Application SHALL be operable on a 375 px wide mobile viewport with no horizontal overflow, all interactive controls having a touch target of at least 44 × 44 px, and all primary content visible without zooming.
5. WHILE the viewport is narrower than 768 px, THE Application SHALL provide navigation through a hamburger menu button in the top-left corner that opens the Mobile_Menu. THE Mobile_Menu SHALL be collapsed by default when the Application loads. THE menu button SHALL have an accessible name, SHALL expose its expanded or collapsed state to assistive technologies, SHALL be operable with the Enter or Space key, and SHALL have a touch target of at least 44 × 44 px. In Map_View, the same button SHALL provide the menu access defined in Requirement 7 AC-15.
6. WHEN the user opens the Mobile_Menu in Main_Menu state, THE Application SHALL display as an overlay above the map the four navigation items in the order defined in Requirement 4 AC-3, the Continent_Shortcut dropdown, and the Trophies and News placeholders, which SHALL remain non-interactive and visually disabled as defined in Requirement 4 AC-4 and AC-5.
7. WHEN the Mobile_Menu is open and the user activates the menu button or presses the Escape key, THE Application SHALL close the Mobile_Menu and return keyboard focus to the menu button.

## Technical Architecture Notes

The following notes record verified findings from pre-design research. They inform the open questions below and must be considered during the design phase.

### MapLibre GL JS Globe Projection

MapLibre GL JS 5.0 (released January 2025) introduced a native globe projection, which MapLibre GL JS 6.x keeps. The project uses 6.18.0. Key verified properties:

- Renders the same vector tile data as the Mercator map — no separate Three.js scene or second canvas is required.
- The projection transitions smoothly from globe to Mercator via a shader-driven `globeness` parameter. The default range is around zoom 10 to 12; the approved design overrides it with an `interpolate` expression over zoom 5 to 7 (revised after the Checkpoint 3 map review). This transition is designed to be imperceptible and matches the seamless requirement in Requirement 5.
- Globe rotation, panning, and zoom gestures are natively supported and behave intuitively.
- Custom background layers (underwater environment, particles, fish silhouettes) must be added as custom MapLibre layers or as separate DOM/canvas elements composited behind the MapLibre canvas.
- The default globe-to-Mercator transition zoom level (~10 to 12) can be adjusted through the style's projection expression; the design coordinates it with the Sidebar panel animations in Requirement 5 (panels at zoom 3, projection blend at zoom 5 to 7).

**Implication for OQ-04:** The preferred architecture is a single MapLibre GL JS instance using globe projection, eliminating the need to composite separate Three.js and MapLibre canvases. A separate Three.js globe remains a fallback only if concrete limitations are identified during the design phase.

### OpenFreeMap Tile Provider

Verified directly against [openfreemap.org](https://openfreemap.org) and its [Terms of Service](https://openfreemap.org/tos/) (last updated October 2026):

- Completely free for commercial use with no request limits, no API key, and no registration.
- Attribution is handled automatically by MapLibre GL JS.
- Three ready-made styles are available (Liberty, Bright, Positron), all customisable via the Maputnik editor. The customised style JSON must be self-hosted.
- Offline downloads are permitted up to 3,000 tiles or 50 MB per download.
- No SLA guarantee; the service is run by a single maintainer and funded by donations. This is a reliability risk to document in the design phase.
- Map data is from OpenStreetMap; the tile schema is OpenMapTiles (MIT licence).

**Implication for OQ-05:** OpenFreeMap is the leading candidate for the tile provider. The design phase must verify that its available styles can be customised to match the green/blue game-inspired palette in Requirement 6 AC-3, and must document the no-SLA reliability risk with any proposed mitigation (e.g., self-hosting as a fallback).

## Open Questions

These three technical questions were resolved in the approved technical design (design.md): OQ-04 uses a single MapLibre GL JS instance with native globe projection; OQ-05 uses OpenFreeMap tiles with a customised Liberty style; OQ-08 originally set the Zoom_Threshold to zoom 5 and the projection transition to zoom 9–11; after the Checkpoint 3 map review (owner-approved) these are zoom 3 and zoom 5–7. The table is kept for traceability.

| ID | Question | Affects | Owner |
|----|----------|---------|-------|
| OQ-04 | Confirm whether MapLibre GL JS globe projection satisfies all visual and interaction requirements, including the custom underwater background (Requirement 3) and seamless panel-transition coordination (Requirement 5). If concrete limitations are found, document them and evaluate a separate Three.js globe as a fallback. Explain trade-offs and risks; do not silently weaken Requirement 5. | Requirements 1, 3, 5 | Engineering |
| OQ-05 | Confirm that an OpenFreeMap style (Liberty, Bright, or Positron) can be customised to match the green/blue game-inspired palette in Requirement 6 AC-3. Document the no-SLA reliability risk and propose a mitigation strategy. Verify attribution requirements are met. | Requirement 6 AC-3 | Engineering |
| OQ-08 | Determine the recommended Zoom_Threshold value for the globe-to-Mercator transition, taking into account MapLibre's internal ~zoom-12 default. Confirm whether the threshold is configurable for visual testing. Specify how the Sidebar panel animations in Requirement 5 AC-3 and AC-4 will be coordinated with the projection transition. The threshold must remain adjustable during development. | Requirements 5, 7 AC-7 | Engineering |
