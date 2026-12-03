# Fiskekartan

Fiskekartan is an interactive global fishing map with a game-inspired look (dark aquatic style with restrained bronze ornaments). The world globe is the main menu. Built for the Kiroween 2026 hackathon by a solo developer working with AI assistance (Kiro).

> Draft README. Licence and public release details are open owner decisions, see `docs/deployment/kiroween-launch-runbook.md`.

## Features

- Globe and map with a 3D archipelago relief style, zoom-dependent detail and restricted-area information.
- Accounts with e-mail confirmation, usernames and optional TOTP two-factor authentication.
- Fishing spots (pins): private by default, optional public sharing, notes, fish species, photos (processed to WebP on the server) and a photo gallery.
- A 3D Pin Creator for each user's own pin design, shown on the map and in profiles.
- Favourites (copying other users' public spots), user profiles with popular spots.
- Fish Compendium with a species register (100 species) and a profile reader.
- Reporting and moderation tools for administrators (admin accounts require a second factor).
- Guest mode: read-only access to public data without an account.
- Trophies and News are visual placeholders.

## Tech stack

- Frontend: React, TypeScript, Vite, MapLibre GL, three.js.
- Backend: Supabase (Postgres with Row Level Security, Auth, Storage, Edge Functions, pg_cron).
- Tests: Vitest, fast-check, pgTAP, Node test runner.
- Hosting plan: Vercel (frontend) and a separate Supabase project (backend).

## Local setup

1. `npm ci`
2. Start the local Supabase stack (Docker required): `npm run db:start`
3. Create a git-ignored `.env` with `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` from `npx supabase status -o env`.
4. `npm run dev`

Details, test accounts and manual test guides: [`supabase/docs/local-testing.md`](supabase/docs/local-testing.md).

Checks: `npm test`, `npx tsc -b`, `npx oxlint`, `npm run check:secrets`, `npm run test:launch`. Database tests: `npm run test:db:pgtap` and `npm run test:db` (local stack only).

## Deployment

See [`docs/deployment/kiroween-launch-runbook.md`](docs/deployment/kiroween-launch-runbook.md) and [`docs/deployment/launch-checklist.md`](docs/deployment/launch-checklist.md). Never upload a `dist/` built on a developer machine: it contains the local `.env` values. Run `npm run launch:preflight` first.

## Data credits

- Map tiles, glyphs and sprites: [OpenFreeMap](https://openfreemap.org), based on [OpenMapTiles](https://openmaptiles.org) and data from [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL).
- Country and coastline data: [Natural Earth](https://www.naturalearthdata.com) (public domain).
- Species taxonomy references: [GBIF](https://www.gbif.org).

## Image credits

All illustrations and images were created with OpenAI's ChatGPT for the Fiskekartan project. Use is subject to OpenAI's terms and applicable law. No other claim is made.

## Fish Compendium content

The 100 Fish Compendium profiles are prepared as `approved` (publication approval, not a separate fact check) and are published only through the B1 import after the owner's production approval. The illustrations were created with OpenAI's ChatGPT (see [Image credits](#image-credits)). The remaining check before public release is that no external reference images with restrictive rights were used. The public app shows the species register (names) and only profiles that have been explicitly published.

## Licence

No licence has been chosen yet. Until one is added, all rights are reserved.
