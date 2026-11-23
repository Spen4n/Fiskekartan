# Profile view (M3, D-48 pattern)

Opened by My Profile (signed in), by the popup's "Created by <name>" link and by `openProfile(userId)`.
`ProfileNavigationProvider` (in `App.tsx`, `viewAvailable`) keeps the back stack; `ProfileHost` mounts
`ProfilePanel` for the current target inside the popup and map providers (so it can open the pin popup and
"View on Map"). Guests see the existing `AuthPanel`; it hands over to the profile when sign-in succeeds.

## Layout

```
+-----------------------------------------------------------+
| ‹ Back   Username                                    ×    |
|          ♥ n favourites received                          |
+-------------------+---------------------------------------+
| animated 3D pin   | [Edit Pin Design] [Sign out]   (own)  |
| (PinSlot3D, one   | Most popular spots                    |
|  WebGL context)   |  [card][card][card]  (empty = label)  |
|                   |  Show more ▾  -> filter (own) + list  |
|                   | My favourites   Coming soon   (own)   |
|                   | Photos          Coming soon           |
|                   | More about <name>  Coming soon        |
+-------------------+---------------------------------------+
```
Portrait phones: full-screen sheet, pin on top. Landscape phones: two columns.

## Presentation files (safe to restyle)

| File | What it controls |
|---|---|
| `../styles/theme.css` | Shared colours, fonts, frames and shadows. `--fk-art-profile` paints the panel. `--fk-art-pin-stage` paints the pin surface. |
| `profile.css` | Module colours, sizes, spacing, card map height, list height, panel size, breakpoints, reduced motion. Tokens `--pf-*` at the top of `.pf-backdrop` |
| `ProfileView.tsx` | Page layout and section order |
| `ProfileParts.tsx` | `ProfileHeader`, `ProfileSection`, `ProfilePlaceholder`, `ProfilePinCard`, `EmptyCardSlot`, `ProfilePinList` (filter, load more) |

The default theme separates the panel tint (`--fk-profile-fill`, 40%) from the overlay (`--fk-profile-scrim`, 34%). Cards and text rows have their own reading surfaces. Theme images supply the crest, nine-slice frame, header, pin backdrop and lakebed. The lakebed sits below the pin in the two-column layout. The single-column layout gives this space to the profile content.

Layout and palette aliases include `--pf-backdrop`, `--pf-text`, `--pf-text-strong`, `--pf-text-muted`, `--pf-accent`,
`--pf-accent-bright`, `--pf-danger`, `--pf-box-bg`, `--pf-card-bg`, `--pf-map-bg`, `--pf-placeholder-border`, `--pf-radius`,
`--pf-radius-small`, `--pf-space`, `--pf-space-small`, `--pf-font`, `--pf-font-size`, `--pf-font-size-title`,
`--pf-font-size-small`, `--pf-panel-width`, `--pf-panel-max-height`, `--pf-pin-column`, `--pf-target` (44 px),
`--pf-card-map-height`, `--pf-list-max-height`, `--pf-fade-duration`, `--pf-z` (5: below Pin Creator 6, pin popup 8, fullscreen 10).

## Logic files (do not move into the views)

| File | What it does |
|---|---|
| `useProfileData.ts` | Data and permission flags (`canSeePrivatePins`, `canSeeFavourites`, `canEditProfile`), keyed by user id (M2) |
| `ProfilePanel.tsx` | Container: data -> `ProfileView` props; card click (popup), double-click (View on Map, desktop only, 250 ms click delay); own-only controls; Escape |
| `ProfileHost.tsx` | Mounts the panel for the navigation target |
| `ProfileNavigationProvider.tsx`, `ProfileNavigationContext.ts` | Back stack, `openProfile`, `openOwnProfile`, `closeProfile`, `back` |

## Props contract of `ProfileView`

Plain values and callbacks, no hooks, no backend. `status`, `username`, `pin` (node), `favouriteTotal` (null shows "–"),
`topCards` (<= 3 `ProfileCard`), `mapSlotFor?(card)` (node for the mini-map), `onActivateCard`, `onDoubleActivateCard?`,
`listOpen`/`onToggleList`, `listCards`, `listHasMore`, `listLoading`, `listFailed`, `onLoadMore`, `filter` (own only, else
null), `actions` (own only, else null), `showMyFavourites` (own only), `onBack`, `onClose`, `panelRef?`.

## Rules

- Own-only content (filter, Edit Pin Design, Sign out, My favourites) is passed in only when the flags from
  `useProfileData` allow it. Views never decide ownership.
- Placeholders (`ProfilePlaceholder`, `EmptyCardSlot`) are never buttons and never focusable.
- Mini-maps (D-50, M4): pass `mapSlotFor` (or `mapSlot` on `ProfilePinCard`); the card structure stays the same. Without
  it the card shows a neutral box with a map glyph (`data-placeholder="true"`).
- M5 slots: "My favourites" and "Photos" placeholders are replaced by the favourites panel and gallery.
- One WebGL context: `PinSlot3D` is unmounted (disposed) when the profile closes or the target changes.
- No focus trap, so the global fullscreen button (`data-global-control`) stays reachable; if you add one, include it.
- Keep `--pf-z` below the Pin Creator and the pin popup, below 10.
