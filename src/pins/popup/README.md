# Pin popup (D-48, Requirement 31)

One reusable panel. Any view opens it with `usePinPopup().openPinPopup(pinId, known?)`
(the map does now; profiles and favourite lists later). `PinPopupProvider` (mounted in `App.tsx`)
renders the single instance.

## Layout

```
+--------------------------------------------------------------+
| [3D pin preview]  | Name (large)                  ♥ n  ✎  ×   |
|  (own column,     | Created by <username>                      |
|   animated pin)   | Fishing permit: Yes / No / Unknown         |
|                   | [ Description ]  [ Private notes (owner) ] |
|                   | Image gallery: 3 thumbnails  View gallery  |
|                   | ------------------------------------------ |
|                   | Fish species: ONE scrolling row of cards   |
|                   |                                        🗑  |
+--------------------------------------------------------------+
```

- Description and Private notes are two separate boxes side by side (stacked on narrow screens). The notes box
  has its own background token and is rendered only for the owner. Empty boxes show a quiet, non-interactive
  "No description." / "No private notes."
- "Make public / Make private" is **not** in the popup any more. It lives in the edit dialog (see below).
  The small hover/tap preview (`PinLayer.tsx`) still has its own button.
- Mobile portrait: stacked (3D pin on top). Mobile landscape: two columns with a narrow 3D pin column. The panel
  scrolls; the X stays in the header; the fish row stays horizontally scrollable.

## Presentation files (safe to restyle)

| File | What it controls |
|---|---|
| `../../styles/theme.css` | Shared colours, fonts, frames and shadows. `--fk-art-popup` paints the panel. `--fk-art-pin-stage` paints the pin surface. |
| `pinPopup.css` | Module colours, radii, spacing, font sizes, panel size, column ratio, box backgrounds, fish row card width/gap/fade, gallery grid columns, animation durations (tokens at the top, `--pp-*`), responsive rules for desktop, mobile portrait, mobile landscape, safe areas, reduced motion |
| `PinPopupView.tsx` | Layout: 3D pin column, header (title, badges, creator, permit, favourite count, pencil, X), description and notes boxes, gallery strip, divider, fish section, bin |
| `FishRow.tsx` | The fish cards in one horizontal row (scroll behaviour, see below) |
| `PinSpeciesView.tsx` | Frame of the species page inside the same panel |
| `ConfirmDelete.tsx` | Delete confirmation dialog (text `DELETE_CONFIRM_TEXT`) |
| `GalleryViewer.tsx` | Gallery window: grid of ALL images, enlarged view with previous/next and "All photos" |
| `PinSlot3D.tsx` | Canvas for the animated pin (wraps the existing `renderPreview`) |

Tokens: `--pp-bg-top`, `--pp-bg-bottom`, `--pp-backdrop`, `--pp-text`, `--pp-text-strong`, `--pp-text-muted`,
`--pp-accent`, `--pp-accent-bright`, `--pp-danger`, `--pp-field-bg`, `--pp-box-bg`, `--pp-box-notes-bg`,
`--pp-box-border`, `--pp-divider`, `--pp-radius`, `--pp-radius-small`, `--pp-space`, `--pp-space-small`, `--pp-font`,
`--pp-font-size`, `--pp-font-size-title`, `--pp-font-size-small`, `--pp-panel-width`, `--pp-panel-max-height`,
`--pp-pin-column`, `--pp-target` (minimum touch target, 44 px), `--pp-thumb-size`, `--pp-gallery-columns`,
`--pp-fish-gap`, `--pp-fish-card-width`, `--pp-fade-width`, `--pp-fade-duration`, `--pp-z`.

### Fish row behaviour (`FishRow.tsx`)

- One `ul.pin-popup__fish`, `overflow-x: auto`, cards sized by `--pp-fish-card-width` (about 3.3 cards fit, so a
  partial next card is a hint). With more than 3 cards the list gets `pin-popup__fish--scroll` and
  `data-scrollable="true"`; scroll-snap is on.
- Touch: native swipe. Desktop: mouse wheel scrolls the row sideways while it can still move; click-drag scrolls it.
  A drag (more than 5 px) never opens a card: the click that follows the release is swallowed.
- Edge fade: `data-fade-start` / `data-fade-end` are set from the scroll position and drive a CSS mask.
- Clicking a card still opens the species page in the same panel (Back returns).

### Gallery (`GalleryViewer.tsx`)

The strip shows the first 3 thumbnails (`GALLERY_STRIP_COUNT`); a thumbnail opens that image enlarged. "View gallery"
opens the gallery window with ALL images (at most 7) in a grid (`--pp-gallery-columns`); selecting one enlarges it
(Previous / Next / "All photos" / "Close photos"). Escape steps back: enlarged -> grid -> closed -> popup.

## Logic files (do not move into the views)

| File | What it does |
|---|---|
| `usePinPopupData.ts` | Loads pin fields, owner info and design, species, images (active slots, ONE batch of signed URLs, refreshed after 9 min) and, for the owner only, the private note. Derives `isOwner`, `canSeeNotes`, `canDelete`, `canToggleVisibility`, `canEdit`, `showFavouriteCount`. Actions: `deletePin`, `askDelete`, `cancelDelete`, `openSpecies`, `back`, `openGallery(index \| null)`, `showGalleryGrid`, `closeGallery`, `openEdit`, `closeEdit`, `reloadAfterEdit`. Late responses are dropped (`current` flag per effect). |
| `PinPopup.tsx` | Container: hook -> `PinPopupView`; mounts `EditPinForm` as the `editDialog` node; Escape handling (confirmation, gallery, then popup; the edit dialog handles its own Escape); focuses the panel on open |
| `PinPopupProvider.tsx`, `PinPopupContext.ts` | Entry point `openPinPopup`, the backend context, closes on sign-out or user change |
| `../forms/EditPinForm.tsx`, `../forms/PinFormFields.tsx` | Edit dialog and the field components shared with `CreatePinForm` |

## Props contract of `PinPopupView`

Plain values and callbacks only; no backend imports. Key props: `status`, `message`, `name`, `description`,
`permitRequired`, `permitInfo`, `visibility`, `pinType`, `creatorName` (plain text), `design`, `favouriteCount`
(`null` = slot not rendered), `images` (<= 7), `species`, `canSeeNotes` + `note`, `canDelete` + `onDelete`,
`onEdit` (optional; the pencil is rendered only when given), `editDialog` (node from the container, or null),
`speciesView` (node; non-null switches the panel to the species page), `galleryOpen` + `galleryIndex`
(null = grid) + `onOpenGallery(index | null)`, `onGalleryIndexChange`, `onGalleryBack`, `onCloseGallery`,
`confirmDelete` (non-null while confirming), `onClose`, `onOpenSpecies`. See the interface in `PinPopupView.tsx`.

## Edit dialog (pencil, owner only)

`EditPinForm` (in `src/pins/forms/`) edits name, fishing permit, description, private notes, species (`SpeciesPicker`,
ordered, max 15) and visibility. Position and photos are not edited here.

- Pencil is shown (`canEdit`) only for the owner once the pin, the private note and the species list have loaded, so
  a save can never overwrite data that failed to load.
- Only changed parts are saved, in this order: pin fields (direct UPDATE of granted columns, RLS `pins_own_update`)
  -> private note (upsert; empty text deletes the row) -> species (`set_pin_species`) -> visibility
  (`set_pin_visibility`). Backend calls: `PinPopupBackend.updatePin / savePrivateNote / setPinSpecies` and
  `PinsBackend.setPinVisibility`.
- A failed part does not stop the others. The dialog names each part that was not saved (using the mapped messages of
  `describePinError`, e.g. restricted area) and keeps those edits; a second Save sends only what is still unsaved.
  After any success the popup data and the own pins are reloaded.
- Switching to Public shows `PUBLICATION_NOTICE`. Cancel / Escape asks "Discard your changes?" when something changed.
- **Favourite copies** (Requirement 14.7, 14.8): the owner may edit name, permit, description, species and the private
  note of the copy; there is no visibility part because a copy always stays private and cannot be published.
  The dialog says that only the copy changes.
- Not covered: position editing, photo management and `permit_info` (the create form has no such field either).

## Dependencies a redesign must respect

- Permissions come from the hook. Never render owner controls (pencil, bin) or the private notes box
  without their flag/handler; never decide ownership in a view.
- Image URLs expire after 10 minutes. The hook refreshes them; views must not cache or persist URLs.
- One WebGL context per popup (`PinSlot3D`); it is disposed when the popup unmounts. Keep it mounted while the
  species page is shown. Reduced motion stops the turntable.
- Accessibility: `role="dialog"` with `aria-labelledby` the title, an X button named "Close", Escape closes the
  innermost layer, controls at least 44 px, visible focus outline, text alternatives for icon-only buttons.
  There is no focus trap, so the global fullscreen button (`data-global-control`, z-index 10) stays reachable;
  if you add a trap, include `[data-global-control]` in the Tab cycle like `PinCreator.tsx` does. Keep `--pp-z`
  below 10.
- The fish row must stay one horizontal scroll container and a drag must never open a card.
- The small preview (hover on desktop, first tap on touch) is `PinLayer.tsx` / `.pin-info` in `pins.css`, not this folder.

## Integration points not yet working (controls are NOT rendered)

- **Favourite / un-favourite**: `favorite_pin` and `toggle_own_favorite` exist, but other users' pins are not reachable
  on the map yet (no `get_map_zones`, Z1 pending). Add the button when popups open for other users' pins.
- **Report**: the report flow (step F) does not exist.
- **Creator profile link** (`onOpenCreatorProfile`): rendered as a link only when `get_pin_owner_info` gave the owner id
  AND a profile view is registered (`useProfileNavigation().profileViewAvailable`, true once M3 passes `renderView` to
  `ProfileNavigationProvider`). Until then the name is plain text.

## Favourite count and View on Map (M2)

- **Favourite count**: `usePinPopupData` reads `favorite_count` from the existing `get_pin_owner_info` call (no extra
  request). `showFavouriteCount` is true for public Normal_Pins only (0 is shown); it is false for private pins and
  Favorite_Copies (the RPC returns null for copies).
- **View on Map** (`onViewOnMap`): shown when the pin coordinates are known and the map has registered with
  `MapNavigationProvider` (`src/map/`). It closes the popup and the profile view, then flies to the spot with
  `flyToSpot` (zoom `max(current, SPOT_ZOOM)`, `SPOT_ZOOM = PROJECTION_TRANSITION_END + 5`). Crossing the Map_View
  threshold switches the app to Map_View by itself. It receives only coordinates the caller can already read. Other
  users' pins are not drawn on the main map yet (map zones, task 25 / Z1, are pending), but the fly-to works.
