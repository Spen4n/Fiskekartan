# Fiskekartan: Kiroween 2026 submission notes

Draft text for the submission form. Items marked **[OWNER]** need a decision or a value from the owner.

## Summary

Fiskekartan is an interactive global fishing map with a game-inspired look: a dark aquatic style with restrained bronze ornaments. The world globe is the main menu. Users zoom from the globe into a 3D archipelago relief map, place private or public fishing spots (pins) with species, notes and photos, design their own 3D pin in a Pin Creator, copy other anglers' public spots as favourites, and browse an illustrated Fish Compendium of 100 species. Accounts use e-mail confirmation and optional two-factor authentication. Guests can read public data. Moderation and reporting tools protect public content.

## Category **[OWNER]**

The 2026 categories, as listed in public write-ups (to be confirmed on the [official rules page](https://kiroween.devpost.com/rules), which could not be fetched automatically): Resurrection, Frankenstein, Skeleton Crew, Costume Contest.

- **Costume Contest** fits best: the entry is a complete app with a deliberate, themed user interface (globe menu, bronze ornaments, relief map, 3D pins, Atlantis-style compendium).
- Frankenstein is a possible second fit (MapLibre map, three.js pin renderer and Supabase combined), but nothing in the project is built around stitching incompatible technologies.
- Resurrection and Skeleton Crew do not apply.

## How Kiro was used

Checked against the repository (`.kiro/`):

- **Spec-driven development.** Two specs under `.kiro/specs/`, each with requirements, design and tasks:
  - `world-map-foundation`: the globe, map, theme and base app.
  - `accounts-and-pins`: accounts, pins, photos, favourites, profiles, zones, moderation. Its requirements and design record numbered decisions D-1 to D-48 (highest number found in the design document), an architecture baseline, and 43 correctness properties of the form "Property N: ..." in the design document.
- **Steering file.** `.kiro/steering/fiskekartan-guidelines.md` is always included. It fixes the product scope, the dark aquatic look, the "no code before approval" workflow, security rules (no secrets in Git, server-side authorisation) and the deferred water-proximity rule.
- **Task orchestration.** `tasks.md` and `tasks.meta.json` track task status. Tasks were executed one at a time by subagents under an orchestrator, with the owner approving checkpoints.
- **Property-based testing.** Design properties were turned into fast-check tests. 21 test files use fast-check, plus pgTAP and SQL tests for the database rules.
- **Hooks and MCP.** The repository contains no hook files. Kiro's user-level MCP configuration lists a `chrome-devtools` server (outside the repository, not required to run the project). **[OWNER]** Add anything else you used (vibe sessions, other MCP servers) before submitting.

## Tech stack

React 19, TypeScript, Vite, MapLibre GL (map and globe), three.js (3D pins and Pin Creator), Supabase (Postgres with Row Level Security, Auth, Storage, Edge Functions, pg_cron). Photos are validated and converted to WebP on the server by an Edge Function. Tests: Vitest, fast-check, pgTAP, Node test runner. Hosting: Vercel (frontend) and a separate Supabase project.

## Links **[OWNER]**

- Demo: https://fiskekartan-eta.vercel.app/
- Repository: `<public GitHub URL>` (licence: AGPLv3, see `LICENSE`)
- Video: `<video URL>`

## Testing summary

- Unit and component tests (Vitest): 97 test files, 758 tests passing.
- Property-based tests: 21 files use fast-check.
- Database tests (pgTAP and property tests against a disposable local stack) and Node-runner tests for the compendium and launch scripts.
- Static checks: `npx tsc -b`, `npx oxlint`, `npm run check:secrets`, `npm run launch:preflight`.

## Known limitations

- Water-proximity validation (200 m rule) is deferred. Pins can be placed at any valid coordinate. The pin system is structured so a server-side check can be added later.
- Trophies and News are visual placeholders.
- Fish Compendium: 100 species in the register. Profile texts are prepared as `approved` for publication, not independently fact-checked. Only published profiles are shown.
- Map tiles, fonts and sprites come from the free OpenFreeMap service, so the map depends on it being available.
- Region data for the compendium has a European focus.
- All images are AI-generated (ChatGPT) and are not covered by the AGPL code licence. See the README.
