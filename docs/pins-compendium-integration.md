# Pins and the Fish Compendium

## Identity chain

`pin_species.species_id` → species card (`FishCard`, `data-species-target`) → compact species view
(`PinSpeciesCompact`, via `PinSpeciesFlow`) → button "View in Fish Compendium" → `FishCompendium`
opened with `initialSpeciesId`. Only the stable `species_id` travels; names are resolved by the current
fish-name language rule (`registerName`). Favourite copies use the same chain: their `pin_species` rows are
frozen, while the content always comes from the central profile.

Back handling: Compendium → compact view ("Back to species"), compact view → pin panel
("Back to fishing spot") or area panel ("Back to area"). The host panel stays mounted, so map position,
zoom, selected pin and panel state are untouched and the map is not reloaded.

## Content resolver (`src/species/speciesContent.ts`)

`useSpeciesContent(speciesId)` returns `loading`, `unavailable`, or a profile with status `published` or
`review`, with names, scientific name, a facts subset (size, habitat, diet, bait categories) and the
illustration URL. Missing facts stay `null`; the UI shows "No verified information yet." Nothing is invented.
Results are cached per reader and species id; a failed read is remembered for 30 s.

## Reader selection and publication protection

| Mode | Reader | Status |
| --- | --- | --- |
| Normal | `backend.catalogue` (`get_compendium_profile`, published profiles only, B1) | `published`, or `unavailable` when the database returns no profile |
| Local review (`npm run dev:compendium`) | `reviewReader` (`/__compendium_review/`, loopback cookie) | `review` |

The mode decision is the single function `isReviewMode()` (`src/species/reviewMode.ts`), shared with
`MainMenuOverlay`. In normal mode the review reader is never called, so knowing an unpublished slug or id
exposes nothing: the database returns no profile and the compact view shows "A full profile has not been
published yet." with no link. "View in Fish Compendium" is rendered only for `published` or `review`.
Review content is labelled "Editorial preview · Unpublished".

## Illustrations

The illustration is the profile's desktop artwork (`catalogueImage`, base from the reader's
`artworkBase`, else `BASE_URL`). `FishIllustration` takes `illustrated` and `name` (alt text); it shows the
silhouette while loading, when no image exists or when the image fails. Only the pin gallery (`FishRow`)
and the compact view request illustrations; lists such as the area panel and the species picker keep the
silhouette and make no profile requests.

## Mobile swipe

The `FishRow` list uses `touch-action: pan-x`, `overscroll-behavior-x: contain`, and stops
`touchstart/touchmove/pointerdown/pointermove` from propagating, so swiping the row never pans the map
beneath the popup.
