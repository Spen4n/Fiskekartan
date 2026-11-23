# Beautifier guide (Agent Gimp)

Written at HEAD `80b6137`. Fast entry point for the visual rework. It points to real files and to existing READMEs and does not repeat them.
Everything here was read from the repo. Items marked **(OMT knowledge)** come from the OpenMapTiles schema and not from this repo, so check them against real tiles before relying on them.

## 1. How to use this guide and global rules

Read section 1 and 2, then only the area you work on (3 Profile, 4 Compendium, 5 Pin popup, 6 Map). Finish with sections 7 and 8.

**Global rules**
- **Presentation vs logic split (D-48).** Views take plain props and callbacks; hooks/containers own data and permissions. Restyle views and CSS; do not move logic into them. Never decide ownership or visibility in a view.
- **Do not change the MapLibre engine** (`maplibre-gl` version, worker setup in `src/map/maplibreSetup.ts`, camera and navigation in `src/map/mapViewState.ts`, `MapNavigationProvider.tsx`).
- **Globe transition.** Projection blends `vertical-perspective` to `mercator` between zoom 5 and 7. It is set in `public/map-styles/fiskekartan.json` (`projection`) and in `PROJECTION_TRANSITION_START/END` in `src/config/mapConstants.ts`. The two must stay equal.
- **Zoom limits and constants:** `src/config/mapConstants.ts` (min 1, max 18, UI panel threshold 3, label bands, `MAP_COLOR_TRANSITION_START` 10, `TERRAIN_TEXTURE_MIN_ZOOM` 11). Do not change them for visual reasons without the owner.
- **Keep unchanged:** map interactions, pin functionality, geographic correctness, permissions and data flags (`canSeeNotes`, `canEdit`, `canSeePrivatePins` ...), the database and backend (`src/supabase/`, `supabase/`).
- **UI text in English.** Species names stay localised as specified.
- **Style:** dark aquatic with restrained bronze ornaments (`.kiro/steering/fiskekartan-guidelines.md`). No new gamification, no Spawning/Seasonality. Trophies and News stay placeholders.
- **Accessibility.** Targets at least 44 px. Visible focus (existing pattern: `outline: 3px solid #ffe4a1; outline-offset: 2px`). Respect `prefers-reduced-motion`. The global fullscreen button carries `data-global-control` (`src/fullscreen/FullscreenButton.tsx`). Panels have no focus trap so it stays reachable; `PinCreator.tsx` (lines ~28, 143) includes it in its Tab cycle. If you add a trap, include `[data-global-control]`.
- **z-index ladder (verified by grep in `src/**/*.css` and inline styles):**

| Layer | z | Where |
|---|---|---|
| BackgroundScene (underwater scene) | 0 (inline) | `src/components/BackgroundScene.tsx` |
| Map container / canvas | 1 (inline) | `src/components/MapLibreContainer.tsx` (lines ~35, 42) |
| Sidebar, menu placeholders | 2 | `Sidebar.css`, `MenuPlaceholders.css` |
| "+" button / pin panel | 3 | `src/pins/pins.css` |
| Pin info card, pin menu, hamburger button and mobile drawer, list panel | 4 | `pins.css`, `MobileMenu.css` |
| Panels: pin form panel, AuthPanel, Fish Compendium, Profile (`--pf-z`) | 5 | `pins.css`, `AuthPanel.css`, `species.css`, `profile.css` |
| Pin Creator, photo viewer (`.pin-photo-viewer`) | 6 | `PinCreator.css`, `pins.css` |
| Pin popup (`--pp-z`) | 8 | `pinPopup.css` |
| Global fullscreen button | 10 | `FullscreenButton.css` |

  The pin overlay (pins on the map) is z 1 per the owner's ladder. No numeric `z-index` for it was found in CSS; it lives inside the map container's stacking context (not verified further). Internal z 1 values exist inside PinCreator and the popup overlay; they are local. Keep new panels below 10.

## 2. Shared UI theme

`src/main.tsx` imports `src/styles/theme.css` once. Its `:root` properties supply the Undervatten defaults. To add a future theme, override properties in a `:root[data-ui-theme="…"]` rule and select that name on `<html>` in `index.html`. A local adjustment can be scoped to a module. For example, the profile's existing `--pf-accent` inherits `--fk-accent` and can be overridden on `.pf-backdrop`. Layout, interaction states and breakpoints stay with their modules.

| Independent image property | Surface |
|---|---|
| `--fk-art-menu` | Main menu behind the globe, under the vignette and animated scene |
| `--fk-art-profile` | My Profile panel |
| `--fk-art-options` | Reserved until the Options panel exists |
| `--fk-art-compendium` | Fish Compendium panel |
| `--fk-art-popup` | Fishing spot popup panel |
| `--fk-art-pin-stage` | Behind the transparent pin canvas in the profile, popup and Pin Creator |

Each image accepts `url(...)`, a gradient, or `none`. The profile has a separate fill (`--fk-profile-fill`) and overlay (`--fk-profile-scrim`). Other modules retain `--fk-scrim`. The default profile pin backdrop comes from `--fk-profile-stage-art`. Set `--fk-art-pin-stage` to replace the background of all pin viewers, or to `none` to clear them. All backgrounds sit behind the transparent canvas.

The profile uses `--fk-profile-frame`, `--fk-profile-crest`, `--fk-profile-finishing-mark`, `--fk-profile-header-art`, `--fk-profile-lakebed` and `--fk-profile-card-ripples`. Set any of them to `none` to omit that ornament. The frame accepts a CSS `border-image` shorthand. An explicit shared `--fk-panel-frame` overrides the frame in both the profile and popup. The menu wave, corner and brand emblem are independently replaceable through `--fk-ornament-wave`, `--fk-ornament-corner` and `--fk-emblem`.

The main menu, profile and popup use the shared palette and fonts. Profile and popup retain their local `--pf-*` and `--pp-*` aliases. The Compendium and Pin Creator have their background connections. Auth, map controls, map styling, the pin model and the animated scene layers keep their existing styling.

**Breakpoints in use:** `max-width 767px` / `min-width 768px` (sidebar, mobile menu, species, pins, silhouettes, placeholders); `max-width 719px` (profile portrait); `max-width 700px` + portrait (popup, Pin Creator); `max-width 479px` (profile top block); `orientation: landscape` with `max-height 520px` (profile, popup) or `500px` (Pin Creator; keep in sync with `LANDSCAPE_PHONE_QUERY`); `max-height 480px` and `354px` (sidebar); `max-width 1000px, max-height 820px` (Pin Creator header). The breakpoints are not unified: 700/719/767/768 and 500/520 differ slightly. Do not "tidy" them without checking each panel on a phone.

## 3. Area A: My Profile (`src/profile/`)

Contracts, tokens, props and rules are in `src/profile/README.md`. Do not duplicate; read it first.

| Element | File |
|---|---|
| Page layout, section order | `ProfileView.tsx` |
| Header (back, username, favourites received, close) | `ProfileParts.tsx` `ProfileHeader` |
| Animated 3D pin slot | `pin` prop (node), made in `ProfilePanel.tsx` with `src/pins/popup/PinSlot3D.tsx`; CSS `.pf__pin`, `--pf-pin-height`, `--pf-pin-column` |
| Top 3 cards, empty slots | `ProfilePinCard`, `EmptyCardSlot` (`ProfileParts.tsx`) |
| Expanded list and filter, load more | `ProfilePinList` (`ProfileParts.tsx`); data in `useProfileData.ts` |
| My favourites / Photos / More about | `ProfilePlaceholder` (never focusable, not buttons) |
| Reserved mini-map area | `.pf-card__map` in `ProfilePinCard`, prop `mapSlot` / `mapSlotFor` |
| All CSS | `profile.css` |

**Keep:** the `mapSlot` slot and the `.pf-card__map` box with its height token `--pf-card-map-height` (D-50: mini-maps arrive after the Beautifier). Keep `data-placeholder="true"` when no slot is given. Own-only content comes only from props. One WebGL context. `--pf-z` stays 5. Existing layout test: `src/profile/profile.layout.test.ts`.

**Readiness:** good. The view is prop-driven and has its own token block.

## 4. Area B: Fish Compendium (`src/species/`)

| Element | File |
|---|---|
| Panel (title, body, Close), search field, list, loading/empty/error notes | `FishCompendium.tsx` |
| One list entry | `FishCard.tsx` (also used by the picker and the popup) |
| Illustration slot | `FishIllustration.tsx` (props `speciesId`, `slug`, `size` compact/regular/large). Today a generic SVG; a real illustration is meant to be looked up by id/slug here |
| Species page | `SpeciesDetail.tsx` |
| Navigation list/detail | `useSpeciesNavigation.ts` |
| Search headline text | `searchDisplay.ts` (`displayNameForSearchResult`: shows the matched alias, capitalised) |
| Backend access | `SpeciesProvider.tsx`, `SpeciesContext.ts` |
| CSS | `species.css` only (panel `width: min(92vw, 480px)`, `height: min(86vh, 640px)`, z 5; full-screen sheet below 768 px with `padding-top: 64px` to clear menu and fullscreen buttons) |

**Keep:** `species.id` as the stable key (`key={s.id}`, `onSelect(id)`); search through `backend.searchSpecies(q)` (the `search_species` RPC: multilingual, diacritic-sensitive, debounce timer and `counter` guard against late responses in `FishCompendium.tsx`); `displayName` for search results (matched alias headline, capitalisation); `SEARCH_LIMIT` hint; `SpeciesPicker` behaviour (used by the pin forms, shares `species.css` classes `.species-picker*`, `.fish-card*`); `aria-label`s "Search fish" and "Fish species".

**Can a much larger, richer design work without logic changes?** Mostly yes for look and size: the panel size, list layout (e.g. a card grid instead of a column), `FishCard` markup and `FishIllustration` are all presentation. Obstacles:
1. **Data fetching is inside the view components.** `FishCompendium.tsx` and `SpeciesDetail.tsx` call `useSpeciesBackend()` and `useEffect` themselves (list load, debounced search, `getSpecies`). They are not pure views like the Profile and popup. The Beautifier can restyle the JSX, but restructuring markup risks breaking the effects and the late-response guards. Suggested fix before a big redesign (small, behaviour-preserving): extract a `useFishCompendiumData` hook and make `FishCompendium` a presentational view. Not done here.
2. `FishCard` is shared by the picker (compact, 44 px rows) and the popup/info card; changes to `.fish-card` affect those too. Scope new styles with a modifier class.
3. Species classes live in the same `species.css` as the `.pin-info__species` row of the map pin card.
4. No per-species image field in the data yet (illustrations are placeholders), so a rich design needs the slot to stay generic.

## 5. Area C: Pin popup (`src/pins/popup/`)

Layout, tokens, props contract, fish-row and gallery behaviour: `src/pins/popup/README.md`. Read it first.

| Element | File |
|---|---|
| Layout and all sections | `PinPopupView.tsx` |
| 3D pin | `PinSlot3D.tsx` |
| Hover/tap small card (not the popup) | `src/pins/layer/PinLayer.tsx`, `.pin-info` in `src/pins/pins.css` |
| Description / private notes boxes | `PinPopupView.tsx`; tokens `--pp-box-bg`, `--pp-box-notes-bg` |
| Gallery strip and window | `GalleryViewer.tsx` |
| Fish cards row | `FishRow.tsx` (+ `PinSpeciesView.tsx` frame for the species page) |
| Owner controls (pencil, bin) | `PinPopupView.tsx`, flags from `usePinPopupData.ts` |
| Delete confirmation | `ConfirmDelete.tsx` |
| Edit dialog | `src/pins/forms/EditPinForm.tsx`, `PinFormFields.tsx` (shared with `CreatePinForm`) |
| CSS | `pinPopup.css` |

**Known Beautifier item:** fish names wrap poorly on narrow screens. Cards are `--pp-fish-card-width` (about 1/3.3 of the row). Adjust the card width token per breakpoint, font size, `overflow-wrap` and line clamp in `pinPopup.css`/`FishRow.tsx` only. Do not make the row wrap into several lines: it must stay one horizontal scroll container.

**Keep:** horizontal swipe/scroll with scroll-snap; the drag-vs-click guard (a drag over 5 px never opens a card, `FishRow.tsx`); the species page rendered inside the same panel with Back; gallery (3-thumbnail strip, grid of at most 7, enlarged view, Escape steps back); permission-dependent rendering; one WebGL context; keep `--pp-z` at 8.

## 6. Area D: map terrain and environments (most important)

### 6.1 How the style is assembled

`MapLibreContainer.tsx` (lines ~94 to 97): fetches `public/map-styles/fiskekartan.json`, then `buildMapStyle()` (labels only), then `applyMapTheme(base, 'archipelago', atlasUrl)`. `App.tsx` passes `initialTheme="archipelago"`.

- **Base colours:** `public/map-styles/fiskekartan.json` (111 layers: 25 symbol, the rest fill/line/raster/background/fill-extrusion).
- **Detail palette and textures:** `src/map/mapTheme.ts` (`themedLayers`, `roadColors`, `detailColor`). Colours blend from the base value to the detail value between zoom 10 and 11 (`MAP_COLOR_TRANSITION_START`).
- **Textures:** layers `relief-*` are added by `mapTheme.ts` (`materialLayer`), starting at zoom 11 (`TERRAIN_TEXTURE_MIN_ZOOM`), opacity ramp 0 at z11, 0.58 x opacity at z12, full opacity at z14.
- **Pattern choice for open ground:** `src/map/terrainMaterials.ts` (`OPEN_TERRAIN_FILTER`, `OPEN_TERRAIN_PATTERN`, a `case` on `subclass` then `class`).
- **Label hierarchy:** `src/map/buildMapStyle.ts` (do not change for visuals; see 6.6).
- **Tests:** `buildMapStyle.test.ts`, `buildMapStyle.property.test.ts`, `fiskekartanStyle.test.ts`, `mapTheme.test.ts`, `terrainMaterials.test.ts`.

### 6.2 Colours today (base style, then archipelago detail palette from z10 to z11)

| Layer id | source-layer | filter | Base | Archipelago override |
|---|---|---|---|---|
| `background` | | | `#6e9b57` | to `#a7a27c`; plus `relief-neutral-ground` pattern from z11 (opacity to 0.75 at z13) |
| `natural_earth` | raster `ne2_shaded` | source maxzoom 6, layer maxzoom 7 | opacity 0.6 until z4, to 0 at z7 | none |
| `park` (+ `park_outline`) | park | polygons | `#5f9450` opacity 0.6 | opacity 0.6 to 0.22 across z10 to 11 |
| `landuse_residential` | landuse | class = residential, minzoom 12 | `#a9b08a` (z9) to `#cbbf9c` (z12) | none |
| `landcover_wood` | landcover | class = wood | `#3f7a3b`, 0.55 | + `relief-forest` |
| `landcover_grass` | landcover | class = grass | `#86ad66`, 0.45 | + `relief-open-ground` |
| `landcover_ice` | landcover | class = ice | `#eef4f6`, 0.8 | none |
| `landcover_wetland` | landcover | class = wetland, minzoom 12 | `#7fa48a`, 0.55 | none |
| `landcover_sand` | landcover | class = sand | `#e2d3a2` | + `relief-sand` |
| `landuse_pitch`, `_track`, `_cemetery`, `_hospital`, `_school` | landuse | class = each | all `#9fbf7d` | none |
| `water` | water | brunnel != tunnel (**no class filter**) | `#23668a` | fill `#104759`, outline `#50988f`; + `relief-water-surface` (`relief:water`, opacity 0.52) |
| `waterway_river`, `waterway_other`, `waterway_tunnel` | waterway | river / not river / tunnel | see JSON | line colour `#287888` (any id starting `waterway_`) |
| `aeroway_fill`, runway, taxiway | aeroway | | | none (minzoom 11) |
| `building` | building | all, minzoom 13, maxzoom 14 | `#cdbf9e` | `#dac5a0`, outline `#796d54` |
| `building-3d` | building | not `hide_3d`, minzoom 14 | | colour ramp by `render_height` (`#dabe93`, `#e2caa8`, `#d2cec0`), opacity 0.98 |
| roads/bridges/tunnels (`road_*`, `bridge_*`, `tunnel_*`) | transportation | by class/ramp/brunnel | | colours from `roadColors` (motorway `#dcad65` ... path `#cdbb92`) |
| `boundary_*` | boundary | admin level | | none |

Water and forest look is **owner-approved and must be preserved** (colours of `water`, `waterway_*`, `landcover_wood`, `park`, and the `relief-forest` / `relief-water-surface` materials). Change other categories first; touch these only with explicit owner approval.

### 6.3 Which land categories exist in the data vs what the style does

Distinguish "real separate category in the tile data" from "only desirable to style".

**Real classes in OpenMapTiles (OMT knowledge, verify on real tiles):**
- `landcover` classes: `farmland`, `ice`, `grass`, `rock`, `sand`, `wetland`, `wood`. Useful `subclass` values include `scrub`, `shrubbery`, `heath`, `fell`, `tundra`, `scree`, `shingle`, `orchard`, `vineyard`, `plant_nursery` (the last ones are used by `terrainMaterials.ts`, so they are real in the data).
- `landuse` classes: `residential`, `commercial`, `industrial`, `retail`, `cemetery`, `military`, `quarry`, `railway`, `suburb`, `neighbourhood`, `pitch`, `track`, `playground`, `garages`, `bus_station`, `school`, `university`, `kindergarten`, `college`, `hospital`, `stadium`, `zoo`, `theme_park`, `dam`, `school`, ... (`landuse` also carries many minor values).
- `park`: one layer (`class` such as park, nature_reserve, protected_area).
- `water`: classes `lake`, `river`, `ocean`, `dock`, `swimming_pool`. `waterway`: `river`, `stream`, `canal`, `drain`, `ditch`.

**What the style does today:**
- Styled separately: landcover `wood`, `grass`, `ice`, `wetland` (z12+), `sand`; landuse `residential` (z12+), `pitch`, `track`, `cemetery`, `hospital`, `school`; `park`; `water` (all classes in one layer); `waterway` river vs all others; `building`.
- **`farmland` and `rock` have no base fill layer.** They show the background colour at low zoom. From z11 they only get a pattern through `relief-open-ground` (`OPEN_TERRAIN_FILTER` = grass, farmland, rock). So in the base colour pass, farmland and rock are indistinguishable from background.
- **Not styled at all:** landuse `commercial`, `industrial`, `retail`, `military`, `quarry`, `university`, `kindergarten`, `stadium`, `zoo`, `railway` and others (they fall through to background/neutral ground).
- **Merged:** `pitch/track/cemetery/hospital/school` share one colour `#9fbf7d`; grass, scrub, heath, and scree are one landcover class `grass` (+ `rock` and `farmland`) split only by pattern; `water` has one colour for lakes, sea and rivers.
- Only the **pattern** is a separate visual category for: forest (grove/crowns at z16), open ground (grassland, scrubland, heathland, scree, bare-rock, field-ochre, field-green), sand, water, neutral ground.
- **Urban:** `landuse_residential` only; commercial/industrial areas are not distinguished. Desirable to style (owner decision): industrial/commercial/retail, military, quarry. These need new layers in `fiskekartan.json` or `mapTheme.ts`; they are available in the data, so no tile change is needed.

### 6.4 Textures and patterns: where they come from and how they are wired

- **Material atlas (sprite sheet):** `public/map-styles/relief/materials.png` (1.2 MB) + `materials.json`, and `materials@2x.png` (3.5 MB) + `materials@2x.json`. Atlas entries (size in px): `grove`, `crowns` (512), `meadow`, `water`, `stone`, `neutral-ground` (128), `field-ochre`, `field-green`, `grassland`, `scrubland`, `bare-rock`, `scree`, `sandland`, `heathland` (256). `meadow` and `stone` are in the atlas but not referenced in the code (unused).
- **Wiring:** `MapLibreContainer.tsx` builds `atlasUrl` = `<style dir>/relief/materials`. `applyMapTheme` appends it as a second sprite with id `relief`, so patterns are referenced as `relief:<name>` (e.g. `relief:grove`). MapLibre adds the `@2x` suffix and `.json`/`.png` itself. The default sprite (`https://tiles.openfreemap.org/sprites/ofm_f384/ofm`) is kept.
- **Pattern layers (`fill-pattern`):** `relief-forest` (wood: `relief:grove`, `relief:crowns` from z16), `relief-open-ground`, `relief-sand`, `relief-water-surface`, background `relief-neutral-ground`.
- **Terrain textures start at zoom 11; colour band blends z10 to z11.** Both are constants in `mapConstants.ts`, independent of labels.
- **Natural Earth shaded raster `ne2_shaded`:** source in `fiskekartan.json` (`https://tiles.openfreemap.org/natural_earth/ne2sr/{z}/{x}/{y}.png`, `maxzoom` 6, tile size 256). Layer `natural_earth` fades from opacity 0.6 (z4) to 0 at z7, so it supplies the globe/low-zoom land look.
- **Replacing a texture:** replace the region of the PNGs in place and keep the entry names, sizes and the `@2x` pair consistent, or edit both JSON files. No code change needed.

### 6.5 Data sources and attribution

- Vector tiles: OpenFreeMap planet (`https://tiles.openfreemap.org/planet`), OpenMapTiles schema, OpenStreetMap data. Raster: Natural Earth (public domain) via OpenFreeMap. Fonts and sprite also from tiles.openfreemap.org.
- Attribution must remain visible (MapLibre attribution control at bottom right; pins panel is placed 56 px above it, `pins.css`). Data credits (species data) are in `src/config/dataCredits.ts`. Check the map attribution string comes from the TileJSON of the sources and is not hidden by new UI.

### 6.6 What can change independently vs what is coupled

**Safe (paint-only, no engine or logic change):** `fill-color`, `fill-opacity`, `fill-outline-color`, `fill-antialias`, `line-*`, `fill-pattern` names, opacity and colour zoom stops, atlas images and entries, extrusion colours/opacity, new `fill` layers for unstyled categories (insert in `fiskekartan.json` or `themedLayers`, keep draw order: landcover/landuse below water and roads), new colours in `roadColors`.

**Coupled (do not change without the owner):**
- `projection` stops (5 to 7) in the style JSON and `PROJECTION_TRANSITION_*`.
- Label layer ids and zoom bands (`COUNTRY_LABEL_MIN_ZOOM`, city tiers, `DETAIL_LABEL_MIN_ZOOM`, `LABEL_FADE_SPAN`) used by `buildMapStyle.ts`; `buildMapStyle.ts` and `mapTheme.ts` look layers up **by id** (`landcover_wood`, `water`, `road_motorway`, `label_city`, ...). Renaming or reordering base layer ids silently drops themed layers or label bands. Tests in `fiskekartanStyle.test.ts` guard some of this.
- `MAP_COLOR_TRANSITION_START`, `TERRAIN_TEXTURE_MIN_ZOOM`, min/max zoom.
- Continent label limb fade (`src/map/continentLabelLimbFade.ts`): runs on camera events, writes a `vis` property into the `continent-labels` GeoJSON source. Pure function `limbVisibility`. Visual change to the label colour is in `buildContinentLabelLayer` (paint only), the fade timing is logic.
- Pin overlay and `fiskekartan-guidelines`: map pins are drawn above the style; no style change should add layers on top of the pin layer.

### 6.7 Obstacles to be aware of

- The palette is spread over two places: base values in JSON and the archipelago overrides in `mapTheme.ts`. A colour edit in one place can be hidden by the other above zoom 11 (colours blend to the `mapTheme.ts` value).
- `theme 'base'` disables all texture and detail colours; only `archipelago` is used by the app.
- Atlas size: 1.2 MB + 3.5 MB are loaded with the style; keep additions small.
- `farmland` / `rock` have no fill layer: adding a colour layer is the simplest way to show them below z11.

### 6.8 Workflow: inventory first

1. List categories (from 6.3): forest, grass/meadow, farmland, scrub/heath, wetland, sand, rock/scree, ice, park, residential, commercial/industrial/retail, military/quarry, sports/school/hospital/cemetery, water (sea/lake/river), buildings, roads.
2. For each, record current colour, pattern, zoom range. (Sections 6.2 and 6.4 are the starting table.)
3. Agree with the owner which categories get their own style, keeping water and forest untouched.
4. Change one category at a time; compare screenshots at fixed places and zooms (section 8).

## 7. Verification

Use `$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User');` before PowerShell commands. Never `cd`; pass a cwd.

| Change | Run |
|---|---|
| CSS-only in an area | `npx vitest run src/<area>` (e.g. `src/profile`, `src/species`, `src/pins/popup`), `npx tsc -b`, `npx oxlint`, `npm run build` |
| Map style (JSON, `mapTheme.ts`, `terrainMaterials.ts`, `buildMapStyle.ts`) | `npx vitest run src/map` (`buildMapStyle*.test.ts`, `fiskekartanStyle.test.ts`, `mapTheme.test.ts`, `terrainMaterials.test.ts`), then `npx tsc -b`, `npx oxlint`, `npm run build` |
| Pin renderer / model | `npx vitest run src/pins/renderer` (and `src/pins/model` if touched) |
| Profile layout | `npx vitest run src/profile` (includes `profile.layout.test.ts`) |
| Secrets | `scripts/check-secrets.mjs` (via the project script in `package.json`) |

Visual work needs no full database suites.

**Manual check:** `npm run dev` (port 5173) on desktop. Phone (Galaxy S22): `adb reverse tcp:5173 tcp:5173` and `adb reverse tcp:54321 tcp:54321`, then open `http://localhost:5173` on the phone (see `supabase/docs/local-testing.md`). Test portrait and landscape. Chrome DevTools device mode is a quick first check.

## 8. Before/after comparison states

Take screenshots before the change and after, same viewport.
- **Profile:** own profile and public profile (another user via the popup "Created by" link); with 0, 1 and 3+ pins; list expanded with filter (own only); desktop, portrait, landscape.
- **Fish Compendium:** full list; search result that matches an alias (e.g. a non-English or diacritic name); selected species page; empty result; loading/error notes.
- **Pin popup:** a pin with more than 3 species (scroll the fish row), several photos (strip + gallery grid + enlarged), private notes (owner), owner controls (pencil, bin, confirm delete), a public pin of another user (no owner controls), species page inside the popup, edit dialog.
- **Map environments** at zoom 5, 7, 10, 11 and 14 over: forest (Småland or Blekinge inland), farmland (Skåne plains), wetland (Öland/Kalmar coast or Hornborgasjön), sand/rock (Gotland coast, Kullaberg), urban (Stockholm or Karlskrona town), water (Karlskrona archipelago, as in `docs/design/02_world_map_karlskrona_style.png`). Also a place with ice or high fell (Abisko) to see `ice` and `heath`.
- **Viewports:** desktop (about 1440x900), mobile portrait (360x800), mobile landscape (800x360).
- **Reference images** (`docs/design/`): `01_world_map_startmenu_globe.png`, `02_world_map_karlskrona_style.png`, `03_pin_popup.png`, `04_fish_compendium.png`, `05_profiles.png`. They are art references, not exact geography.

## 9. Known limitations and obstacles

- **Presentation/logic couplings:** (a) `FishCompendium.tsx` and `SpeciesDetail.tsx` fetch data inside the view (see 4; fix: extract a hook). (b) Modules outside the first UI theme stage still use local palettes (see 2). (c) Map themed layers depend on base layer ids (see 6.6). (d) `FishCard` and `species.css` are shared between the picker, the compendium and the info card.
- **oxlint:** one remaining warning in `src/components/MainMenuOverlay.tsx` (per the owner; not re-run for this guide).
- **Mini-maps deferred (D-50):** keep the `mapSlot` slot in profile cards.
- **Favourite count** is available only through `get_pin_owner_info` (public Normal pins; null for private and copies).
- **Others' pins are not on the main map yet** (task 25 / Z1, `get_map_zones`). Popups for other users open through profiles; test public pins that way.
- **HEIC (PV-1):** not supported for images; do not design an upload flow around it.
- **Signed image URLs expire after 10 minutes** (refreshed after 9 min by `usePinPopupData.ts`). Never cache or persist URLs in new views.
- **Fish illustrations** are placeholders; real art needs a mapping by species id/slug.
- **Text encoding:** do not paste the ellipsis or curly characters through a Windows console; files are UTF-8.
