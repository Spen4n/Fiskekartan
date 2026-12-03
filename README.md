# Fiskekartan

Fiskekartan is an interactive global fishing map with a game-inspired look (dark aquatic style with restrained bronze ornaments). The world globe is the main menu. Built for the Kiroween 2026 hackathon by a solo developer working with AI assistance (Kiro).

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

All images in this project (fish illustrations, backgrounds, theme art, relief material atlases, favicon and the concept images in `docs/design/`) were created with OpenAI's ChatGPT from text descriptions. The owner confirmed on 2026-12-03 that no external reference images were uploaded or used as templates.

- Credit: "AI-generated illustration created for the Fiskekartan project using OpenAI's ChatGPT."
- Rights: "Use subject to applicable OpenAI terms and applicable law."

No exclusive copyright is claimed over the AI-generated images. They are not covered by the AGPLv3 code licence below.

## Fish Compendium content

The 100 Fish Compendium profiles are prepared as `approved` (publication approval, not a separate fact check) and are published only through the B1 import after the owner's production approval. The illustrations were created with OpenAI's ChatGPT (see [Image credits](#image-credits)). The owner confirmed that no external reference images were used. The public app shows the species register (names) and only profiles that have been explicitly published.

## Licence

SPDX-License-Identifier: AGPL-3.0-only

The source code of Fiskekartan is © the Fiskekartan project owner and licensed under the [GNU Affero General Public License, version 3](LICENSE) (AGPLv3).

- **Network use (AGPL section 13):** if you run a modified version that users interact with over a network, you must offer those users the corresponding source. For the official deployment the public GitHub repository of this project is that source offer.
- **Third-party components** keep their own licences. See [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
- **Images** are not covered by the AGPL code licence. See [Image credits](#image-credits).
- **Name and services:** the Fiskekartan name and any future commercial services are not licensed by the code licence.
