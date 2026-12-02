# Pins and Compendium, 100 species: delivery

Branch `feature/pins-compendium-100`, based on `9da6ad9` (`feature/compendium-main-menu-local`).

| Commit | Content |
| --- | --- |
| `3d6473a` | Register the 73 additional species with permanent ids 28 to 100 (not published) |
| `f1da0f5` | Species picker and saved order for 100 species |
| `3741234` | Compact species view and publication-guarded Compendium link in pin and area panels |
| `6326fc0` | Favourite and area species tests for 100 species, FL5 test script fix |
| `f341a3b` | Delivery notes |
| `171686c` | Restore 26.8 status |

Delivery commit(s) for this document and the final test run are added on top by the orchestrator.

## What can be tested now

Without any database change (the owner database still has 27 species):
- Pin form species picker, saved order (‹ ›), the 15-species limit, compact species view in the pin popup, area panel species list.
- Compendium link in pin and area panels. It appears only for species whose profile is published (or in review mode, see below).
- Normal mode: the Fish Compendium shows the 27 published or registered species as before.

Needs the register migration, or the disposable stack:
- All 100 species in search, in the picker and on pins. Until `20261201090000_species_register_100.sql` is applied to the owner database, the 73 new species do not exist there. The disposable stack (`scripts/New-FL5TestStack.ps1`) always applies all migrations, so it has 100.

Review mode (private draft profiles and illustrations, local only):
```powershell
$env:COMPENDIUM_REVIEW_INPUT = (Resolve-Path ..\Fiskekartan-100-privat).Path
npm run dev:compendium
```
The review reader serves draft profiles from the private catalogue on a loopback cookie. Nothing from it is part of `dist/`.

## Needs separate approval: apply the migration to the owner database

Not done by this delivery. Steps (details and rollback in `docs/species-register-100.md`):
1. Back up: `docker exec supabase_db_Fishingproject pg_dump -U postgres -Fc postgres > backup-before-register-100.dump` (store outside Git).
2. `npx supabase migration up`.
3. Verify: `select count(*) from public.species;` returns 100. `select last_value from public.species_species_id_seq;` returns 100 or more.
4. Optional: `npm run compendium:import -- --dry-run --input <private catalogue dir>` with `COMPENDIUM_DATABASE_URL` set. Expect 100 rows and 0 changed profiles.

Rollback: if no pin uses ids above 27 (`select count(*) from public.pin_species where species_id > 27;` is 0), delete them and reset the sequence with `setval('public.species_species_id_seq', 27)`. Otherwise restore the dump, or set the new species to `draft`.

## Windows install and run guide

Prerequisites: Node.js 20 or later, Docker Desktop (WSL 2), Git, optionally Android platform tools (`adb`).
1. `npm ci`
2. Start Docker Desktop, then `npm run db:start`.
3. Create `.env` (git-ignored) from `npx supabase status -o env`. Use only the publishable key, never the secret or service-role key:
   ```
   VITE_SUPABASE_URL=http://127.0.0.1:54321
   VITE_SUPABASE_PUBLISHABLE_KEY=<PUBLISHABLE_KEY>
   ```
4. `./scripts/setup-local-storage-worker.ps1` after each `db reset`.
5. `npm run dev`, open http://localhost:5173.
6. Galaxy S22 over USB: `adb reverse tcp:5173 tcp:5173` and `adb reverse tcp:54321 tcp:54321`, then open `http://localhost:5173` on the phone. Repeat the commands after a reconnect.
7. Review mode: see above. Full DB test run: `powershell -File scripts/Test-CompendiumB1.ps1` (creates and removes its own disposable stack).

## Documentation

- `docs/species-register-100.md`: ids, generator, safeguards, apply and rollback.
- `docs/pins-compendium-integration.md`: how pins link to Compendium profiles and which read path applies in each mode.
- `supabase/docs/local-testing.md`: manual test steps ("Try 100 species in pins").

## Test results (HEAD `6326fc0`)

| Check | Result |
| --- | --- |
| pgTAP (`supabase test db`, disposable stack) | PASS, 28 files, 1035 tests |
| Compendium DB suite (`test:compendium:db`) | PASS, 10 tests |
| Property and HTTP suites (`test:db`) | 72 of 77 pass, 5 fail (pre-existing, below) |
| Frontend `vitest run` | PASS, 94 files, 729 tests |
| `tsc -b` | PASS |
| `oxlint` | 0 errors, 1 warning (`MainMenuOverlay.tsx:45`) |
| `npm run build` | PASS |
| `npm run check:secrets` | PASS, 514 tracked files |
| Draft-leak check on `dist/` | PASS: 1000 distinctive strings, file names and hashes from all 100 private profiles, 0 hits in 17 files |

### Pre-existing failures

The same 5 tests fail on the baseline `9da6ad9` in a disposable stack (run twice on HEAD, twice on baseline for the favourites file). None is caused by this branch and none was changed.

| Test | HEAD | Baseline 9da6ad9 | Classification |
| --- | --- | --- | --- |
| favorites.test.ts, Property 14 | fails: `value out of range: underflow` (float8 in `map_point`, generated coordinate such as -5e-324) | fails with the same error (via `create_pin`) | Pre-existing, seed dependent. Test generator produces subnormal coordinates. |
| storage.test.ts, copy owner reads inherited image | fails: `uploads_pending`, HTTP 400 | same | Pre-existing, `process-upload` returns 400 in the disposable stack |
| storage.test.ts, listing pin-images | fails: expected 1, got 0 | same | Pre-existing, follows from the failed upload |
| storage.test.ts, clients cannot write | fails: 400 instead of 200 | same | Pre-existing, same upload step |
| storage.test.ts, process-upload stores WebP | fails: 400 instead of 200 | same | Pre-existing, same upload step |

The root cause of the HTTP 400 in `process-upload` was not investigated. Property 14 would be fixed by restricting the coordinate generator to non-subnormal values.

## Remaining limitations

- `search_species` returns at most 10 results.
- Baits are empty for all species.
- Illustrations exist only for published profiles or profiles in review mode.
- The area species list and the picker show silhouettes, not illustrations.
- The mobile illustration variant is not used yet.
- oxlint warning `react(set-state-in-effect)` in `src/components/MainMenuOverlay.tsx:45`.
- The 5 pre-existing test failures listed above.
- All 100 profile texts are still drafts without editorial fact sign-off, and no profile is published by this delivery.

## UI polish (items 1–5)

| # | Change | Commit |
|---|---|---|
| 1–2 | Earlier polish items (see the commit message) | `15d969b` |
| 3–4 | Item 3 (see the commit message) and shared extended hover preview for map pins and cluster list rows | `f194e3c` |
| 5 | Static 3D pin thumbnail beside each name in the area (cluster) spot list | `ca508d9` |
| Tasks | Task status update | `6758bf5` |

Item 5 files: `src/pins/renderer/PinSnapshot.ts` (new), `src/pins/renderer/PinRenderer.ts` (re-export),
`src/pins/preview/pinThumbnails.ts`, `PinThumb.tsx`, `PinThumb.test.tsx` (new), `src/pins/zones/ZonePanel.tsx`,
`src/pins/zones/mapZonesApi.ts` (optional `designs()`), `src/auth/AuthProvider.tsx` (cache clear), `src/pins/pins.css`.

- Design source: the existing `get_pin_owner_info` RPC, one call per page (30 ids, limit 50). It returns the
  owner's design for normal pins and the frozen snapshot for the caller's own copies. No SQL changed.
- Rendering: one lazily created offscreen WebGL renderer (one context) draws thumbnails one at a time with the
  existing `buildPin`, lights and shared caches, then returns PNG object URLs. Cached by design JSON; rows render
  only once visible (IntersectionObserver). Disposed when the last row unmounts (panel closes) or after 2 s idle.
  The cache is revoked on sign-out or user change.
- WebGL contexts: thumbnails add at most 1, only while the area panel is open. Maximum at once: map overlay (1) +
  Pin Creator preview (1) + popup pin (1) + thumbnails (1), plus MapLibre's own context.

Limitations: look and timing of the thumbnails (framing, `preserveDrawingBuffer` on the S22, many distinct designs
on one page rendering one after another) can only be checked in a browser or on the device. Spots whose design
cannot be read (RPC error) keep the placeholder.

Regression for items 1–5 (no DB code changed, so the DB suites were not run): `npx vitest run` 96 files / 750 tests
passed, `npx tsc -b` clean, `npx oxlint` only the known `MainMenuOverlay.tsx:45` warning, `npm run build` ok,
`npm run check:secrets` clean. `dist/` was scanned against the private delivery (file names, SHA-256 hashes, 1463
distinctive profile strings): 0 hits.

## Visual fixes after browser review

- `3468158`: fish cards are filled with the subject band (`subjectFit`). It never cuts horizontally and changes nothing when a plate has no bounds.
- `cd9043e`: hover preview uses a 3-column stacked layout with whole-word names.
- `d9e8d4f`: compact Fish in This Area cards.

Browser review was done with chrome-devtools as a guest in local review mode at 1440, 1024 and 390 px: map hover on pins with 3 and 10 species, cluster-list hover, area panel with 11 and 15 species, pin panel, compact view.

Not reviewed: a 1-species hover (no such public pin in the local data) and hover on touch (by design not shown).

Limitations:
- Plates without `subjectBand` (e.g. Arctic char, Atlantic cod) stay unscaled and look small.
- One full test run had 3 timing-related failures. They passed on re-runs.
