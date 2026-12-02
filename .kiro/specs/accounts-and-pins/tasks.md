# Implementation Plan: Accounts and Pins

## Overview

This plan implements the `accounts-and-pins` spec as described in design.md and requirements.md. The stack is Supabase (PostgreSQL, Auth, Storage, Edge Functions in TypeScript on Deno, pgTAP) and the existing React + TypeScript + Vite web client. Tests use pgTAP for database rules, fast-check with Vitest for TypeScript logic and for database-level properties (`npm run test:db`), and a concurrency script for parallel-request scenarios.

Work follows the owner priority order: (1) database and Supabase foundation, (2) authentication and permissions, (3) pin system and Pin Creator v1, (4) remaining features. Step letters (A, B, C, D, E0, E, F, G, H, L, S1, Z1, P2/P3) refer to the Implementation Order in design.md.

| Order | Top-level tasks | Scope |
|---|---|---|
| 1 | 1–3 | Gate, step A: local Supabase foundation, PV-9 |
| 2 | 4–5 | Step B: accounts, design validation, profiles; review |
| 3 | 6–19 | Steps C, D, E0, E, S1, P2/P3: pins, species, favourites, images, renderer, Pin Creator |
| 4 | 20–29 | Steps F, Z1, G, H, L, GDPR review: moderation, notifications, account deletion, map zones, frontend |

**Gate rules (mandatory)**

- A task titled "Gate" or "Checkpoint" is a stop point. The executing agent finishes the report, then waits for explicit owner approval before starting any later task.
- Any verification failure (PV-1 to PV-4, PV-9) that would require a change to the architecture or to a requirement is reported to the owner and work stops. No requirement is changed without approval (D-29, Requirement 28.15).
- No Docker Desktop, Supabase CLI, Three.js or other installation, and no migration run, happens before the matching gate has been approved.
- The owner has approved this task list, so Z1 may run once steps C and D exist (Requirement 28.23). The owner still reviews the Z1 results and chooses the zone method before task 25 (task 24).

**Git and file rules**

- Work on the branch `feature/checkpoint-3`, separate from `master` and the earlier stable branches. Never reset, force-push or overwrite existing work. Do not modify `.kiro/specs/accounts-and-pins/requirements.md`, `design.md` or `architecture-baseline.md`, and do not change `world-map-foundation` code except where a task says so.
- Stage specific files by name. Commit only after the owner approves; do not push unless asked.
- Never commit secrets. The service role key, Turnstile secret and `REPORT_IP_SALT` live only in Edge Function secrets or the git-ignored `.env`.
- Do not start long-running servers from the agent. The owner runs `npm run dev` and `supabase start` in their own terminal when needed.

**Testing notes**

- Security, permission, RLS, quota, image-limit, concurrency and notification tests are required, not optional.
- Each correctness property in design.md is its own test sub-task, tagged `Feature: accounts-and-pins, Property N: <text>`, with at least 100 iterations. No property-based testing framework is written from scratch.
- Database properties run as fast-check suites in `npm run test:db`, one transaction per iteration rolled back, with simulated users through `SET LOCAL role` and `request.jwt.claims` (`aal1` / `aal2`).
- Only sub-tasks that are genuinely optional carry the `*` marker.

## Tasks

- [x] 1. Gate: owner approval to install the local Supabase toolchain
  - STOP. Ask the owner to approve (a) installing Docker Desktop under free licence terms for a personal project (D-5), (b) installing the Supabase CLI as an npm dev dependency, and (c) running local migrations against the local stack
  - Do not install anything, create `supabase/` or run any migration until the owner approves
  - _Requirements: 1.7, 1.8_

- [x] 2. Step A: database and Supabase foundation
  - [x] 2.1 Install the Supabase CLI and initialise the local project
    - Run `npm install -D supabase`; add npm scripts for `supabase start`, `stop`, `db reset`, `test db`
    - Run `supabase init` to create `supabase/`; keep a single `supabase/migrations/` folder for the local stack and any later cloud project (D-1)
    - Configure `supabase/config.toml`: email confirmations enabled, password reset by email, no paid services, no Storage image transformation
    - _Requirements: 1.1, 1.3, 1.6, 3.6, 3.7_
  - [x] 2.2 Set up secret handling
    - Create `.env.example` with names only (`SUPABASE_SERVICE_ROLE_KEY`, `TURNSTILE_SECRET`, `REPORT_IP_SALT`, `TURNSTILE_SITE_KEY`) and no values
    - Ensure `.gitignore` covers `.env`, `.env.*` (except `.env.example`) and `supabase/.temp`, `supabase/.branches`
    - Add a repository check script that fails if a Git-tracked file contains a service-role-key pattern or a Turnstile secret; document where Edge Function secrets are set
    - _Requirements: 1.4, 1.5, 1.2_
  - [x] 2.3 Write the foundation migration
    - Enable extensions (`postgis`, `unaccent`, `pgcrypto`, `pg_cron`, `pg_net`); create the `private` schema (not exposed through the API)
    - Revoke default table and function privileges from `PUBLIC`, `anon` and `authenticated`; document the explicit allow-list pattern (`REVOKE ... FROM public, anon, authenticated` then `GRANT` per function)
    - Create `admin_users` (no API grants, writes rejected), `private.assert_user()` and `private.assert_admin()` (admin row and `auth.jwt()->>'aal' = 'aal2'`), and the stable error code helper (SQLSTATE class `FK`, no internal details)
    - Apply the conventions: `text` + `CHECK` instead of enums, UUID keys, PostGIS geography, `timestamptz`
    - _Requirements: 2.1, 2.4, 2.5, 2.6, 2.7, 2.8, 2.12, 2.13, 2.17, 2.20, 24.1, 24.2, 24.3, 24.4_
  - [x] 2.4 Set up pgTAP and the test helpers
    - Enable pgTAP; create `supabase/tests/` with helpers to create simulated users and to act as `anon`, a user, another user, a recipient, an Admin with `aal2` and an Admin with `aal1`
    - Add the script `npm run test:db:pgtap` that runs `supabase test db`
    - _Requirements: 29.7_
  - [x] 2.5 Set up the database property-test harness
    - Create `npm run test:db` (Vitest project) that connects to the local stack, runs each fast-check iteration inside a transaction that is rolled back, and exposes helpers for role and JWT claim simulation
    - Add a harness smoke test that proves rollback isolation
    - _Requirements: 29.9_
  - [x] 2.6 Write pgTAP tests for the foundation
    - Test `assert_user` (null `auth.uid()` rejected), `assert_admin` for `anon`, a normal user, an Admin with `aal1` and an Admin with `aal2`
    - Test that `admin_users` writes through the API are rejected and that default privileges are revoked
    - _Requirements: 2.1, 2.4, 2.17, 24.3, 24.4_
  - [x] 2.7 Write the security meta-tests
    - Every SECURITY DEFINER function has `search_path` set to the empty string; function privileges for `anon` and `authenticated` equal the allow-list exactly (initially empty plus `service_role`-only functions as they appear)
    - RLS is enabled on every `public` table; no `public` view or materialized view is readable by `anon` or `authenticated` unless `security_invoker` is set, and none reads `profiles`, `user_settings`, `user_pin_designs` or `auth.users`
    - Structure the allow-list file so later steps only add entries; the `favorite_count` consistency check is added in step D
    - _Requirements: 2.2, 2.3, 2.6, 2.8, 2.9, 2.10, 2.11, 29.8_
  - [x] 2.8 Verify email-change blocking for direct Auth API calls (PV-9, D-23)
    - Run the five candidate checks listed in design.md "Email Change Verification": direct `updateUser({ email })` with an authenticated session, Auth configuration options, Auth hooks, a database-level guard on the `auth` schema, and local versus cloud parity
    - Record the outcome in `supabase/docs/pv9-email-change.md`; do not pre-decide a solution
    - IF no mechanism can block the call, THEN report this to the owner and stop all work until the owner decides (Checkpoint 3 enforces the stop)
    - If a mechanism exists, add a test that a direct Auth API email change is rejected
    - _Requirements: 3.9, 3.11, 3.12, 29.23_

- [ ] 3. Checkpoint A: foundation and PV-9 review, STOP for owner approval
  - Run `npm run test:db:pgtap`, `npm run test:db`, `npx tsc -b` and `npm run lint`; record results
  - Report what was implemented, the PV-9 result and any limitation; propose a commit of specific files
  - If PV-9 found no way to block email change, wait for the owner's decision before starting task 4
  - Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 1.x, 2.x, 3.9, 3.11, 3.12_

- [x] 4. Step B: accounts, profiles, design validation and permissions
  - [x] 4.1 Create the pin design TypeScript module
    - Create `src/pin-design/` with `types.ts`, `validatePinDesign(value: unknown)`, `palettes/v1.ts` (48 colours in Baseline 3.15 order), `defaults.ts` ("Flötet": cone M colour 0 rotX 180; sphere M colour 9; cylinder S colour 15; every `gapAbove` 0)
    - Create shared fixtures `src/pin-design/fixtures/valid/*.json` and `invalid/*.json` covering every rule (unknown key, `rotZ`, position field, 0 and 4 shapes, bad shape, colour, size, rotation, gap, version)
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.8, 8.3_
  - [x] 4.2 Write the property test for design validation
    - **Property 1: Pin design validation accepts exactly valid designs**
    - fast-check generates valid designs and single invalid mutations
    - **Validates: Requirements 6.1, 6.2, 6.3, 6.4**
  - [x] 4.3 Write the property test for the TypeScript round trip
    - **Property 3: Pin design round trip (serialise and parse)**
    - **Validates: Requirements 6.11**
  - [x] 4.4 Write the palette and default unit tests
    - Snapshot or checksum test that fails when palette v1 content or order changes
    - Unit test that "Flötet" validates and has `gapAbove` 0 on all three shapes
    - _Requirements: 6.8, 6.9, 6.10, 8.3_
  - [x] 4.5 Write the accounts migration
    - Create `profiles` (no `avatar_path`, unique index on `lower(username)`), `user_settings` (`default_pin_visibility`, `map_style` original/classic, `background_theme` lake/deep_sea), `user_pin_designs`, `pin_design_defaults` (one active row)
    - Create `public.is_valid_pin_design(jsonb)` as an immutable SQL function with the exact key-set rules; add CHECK constraints on both design tables
    - Seed default version 1 "Flötet" with `is_active = true`
    - Enable RLS: own-row `SELECT`/`UPDATE` for `authenticated` only; no table privileges for `anon` or other users on the three tables
    - _Requirements: 3.2, 3.3, 3.4, 4.11, 5.1, 5.2, 5.4, 5.8, 6.5, 6.7, 8.2, 8.3, 8.12_
  - [x] 4.6 Implement the sign-up trigger and Auth behaviour
    - Create `private.handle_new_user` (SECURITY DEFINER): read the username from `raw_user_meta_data`, insert `profiles` and `user_settings`, copy the active default design into `user_pin_designs` in one transaction; an invalid or duplicate username aborts the registration
    - Confirm email verification and password reset are enabled in config; add an example test of the config
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.10, 8.1_
  - [x] 4.7 Write the TypeScript and SQL agreement test
    - **Property 2: TypeScript and SQL validators agree**
    - Run the shared fixtures through `validatePinDesign` and `is_valid_pin_design` (pgTAP and Vitest); fast-check compares both on generated and arbitrary JSON; rejected values cannot be written to `user_pin_designs` or `pin_design_defaults`
    - **Validates: Requirements 6.5, 6.6, 6.7**
  - [x] 4.8 Write the database round-trip property test
    - **Property 3: Pin design round trip (store and read back)**
    - **Validates: Requirements 6.11**
  - [x] 4.9 Implement `change_username` with tests
    - RPC with the 30-day rule, validation and `username_changed_at`; error codes `username_taken`, `username_change_too_soon`, `invalid_username`; grant to `authenticated` only
    - **Property 5: Username validation and case-insensitive uniqueness** (registration and change)
    - **Property 6: Username change limit**
    - **Validates: Requirements 3.2, 3.3, 4.4, 4.5, 4.6**
    - _Requirements: 3.2, 3.3, 4.4, 4.5, 4.6_
  - [x] 4.10 Implement `get_public_profile`
    - Exact, case-insensitive username key; returns only `username` and `design_data`; only for confirmed accounts without `deletion_requested_at`; works for users without public pins; identical empty result for unknown, unconfirmed, deletion-requested and malformed names; granted to `anon` and `authenticated`
    - No view, no pattern, prefix or paging over accounts (D-34)
    - _Requirements: 4.7, 4.9, 4.10, 4.12, 8.9, 8.10, 8.11_
  - [x] 4.11 Write the profile privacy and enumeration tests
    - **Property 35: Profile read exposes only permitted fields and no account list** (the `get_public_profile` part; the pin-based functions are added in task 6.9)
    - As `anon` and as another user, direct `select` on `profiles`, `user_settings`, `user_pin_designs` fails; a user without public pins returns exactly username and design; no email, settings or private data is reachable; a catalogue test asserts no allow-listed function lists accounts
    - **Validates: Requirements 4.7, 4.9, 4.10, 8.9, 8.10, 8.11, 8.12, 29.18, 29.19**
  - [x] 4.12 Write the authentication flow tests
    - An unverified account is treated like a Guest (no session, and `assert_user` second layer); no function changes the registered email; email is never exposed publicly
    - _Requirements: 3.6, 3.8, 3.9, 29.7_
  - [x] 4.13 Write the privilege and RLS matrix tests for step B tables
    - pgTAP matrix for `anon`, owner, other user, Admin `aal1`, Admin `aal2` on `profiles`, `user_settings`, `user_pin_designs`, `pin_design_defaults`, `admin_users`; extend the meta-test allow-list with the step B functions
    - _Requirements: 2.8, 2.9, 2.10, 2.11, 2.12, 2.17, 5.8, 29.7, 29.8_

- [ ] 5. Checkpoint B: accounts and permissions review, STOP for owner approval
  - Run all tests (`npm test`, `npm run test:db`, `npm run test:db:pgtap`, `npx tsc -b`, `npm run lint`); record results
  - Report what was implemented, limitations and manual verification steps; propose a commit
  - Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 2.x, 3.x, 4.x, 5.x, 6.x, 8.x_

- [x] 6. Step C: pin core, quotas, restricted areas and notes
  - [x] 6.1 Write the pins migration
    - Create `pin_registry`, `pins` (including `is_favorite`, `pin_design_snapshot`, generated `location`, CHECK constraints), unique index `pins_one_copy_per_original`, GiST index
    - Triggers `pins_registry_sync`, `pins_favorite_count`, `pins_protect_columns`, `pins_updated_at`; column privileges (`SELECT` without `owner_id` and `pin_design_snapshot`, `UPDATE` of content columns only, no `INSERT` or `DELETE`); RLS for public normal pins and own rows
    - _Requirements: 2.14, 2.15, 2.16, 9.9, 14.6, 14.7, 14.11, 16.6, 16.7_
  - [x] 6.2 Write the private notes migration
    - Create `pin_private_notes` (max 5000 characters, empty allowed, cascade on pin delete); owner-only policies including on public pins and Favorite_Copies
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5_
  - [x] 6.3 Implement quotas and the restricted-area mechanism
    - Create `pin_activity_log` (no API access) and the per-user advisory-lock quota function (publish 10 per 24 h and 40 per 7 days; private 30 per 24 h; copy 30 per 24 h; rolling windows)
    - Create `restricted_zones` (non-empty `source_url`, empty list allowed, readable by all) and trigger `pins_restricted_zone` for every write path; create the `purge-activity-log` daily cron job
    - _Requirements: 10.1, 10.2, 10.3, 10.5, 10.6, 10.7, 10.8, 10.10, 13.1, 13.2, 13.3, 13.5, 13.6, 13.9, 13.10_
  - [x] 6.4 Implement the pin RPCs
    - `create_pin`, `set_pin_visibility` (only path for visibility changes), and a first version of `delete_own_pin`; apply the function security checklist; return stable error codes
    - Validate name (1 to 80 after trimming), permit info (500), description (2000), coordinates, permit status; use `default_pin_visibility` when none is given; edits and deletes consume no quota
    - Keep the creation path structured so a server-side proximity validation step can be added later; no 200 m check in this version
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.8, 9.11, 9.12, 9.13, 10.4, 13.7, 13.8, 2.1, 2.5, 2.6_
  - [x] 6.5 Write the protected-write tests
    - **Property 18: Protected writes are rejected**
    - Direct updates of `owner_id`, `pin_type`, `original_pin_id`, `visibility`, `pin_design_snapshot`, `is_favorite`, and direct inserts into `pins` and `pin_images`, fail and leave data unchanged
    - **Validates: Requirements 2.14, 2.15, 2.16**
  - [x] 6.6 Write the restricted-area tests
    - **Property 8: Restricted-area rule on every write path**
    - Cover RPC insert, visibility change and direct latitude/longitude update; private pins accepted inside a zone; adding a zone leaves existing public pins unchanged
    - **Validates: Requirements 10.1, 10.2, 10.3, 10.5, 25.8**
  - [x] 6.7 Write the quota tests
    - **Property 11: Publish quota over rolling windows**
    - **Property 13: Edits, deletions and self-favourite toggles consume no quota** (the favourite toggle part is completed in task 11.6)
    - Concurrency script: 20 parallel publishes by one user accept exactly 10
    - **Validates: Requirements 13.1, 13.5, 13.7, 13.8, 13.9, 15.3, 29.1**
  - [x] 6.8 Write the private note tests
    - **Property 9: Private notes are never exposed**
    - Only the owner can read through any table, function or Storage path; deleting the pin deletes the note
    - **Validates: Requirements 11.2, 11.4, 11.5**
  - [x] 6.9 Implement the pin-based profile RPCs
    - `get_profile_favorite_total`, `list_profile_pins` (keyset paging, at most 50, public normal pins only) and `get_pin_owner_info` (at most 50 pin ids; public pins and caller-owned copies only; no owner id parameter); extend the privilege and allow-list tests
    - **Property 35: Profile read exposes only permitted fields and no account list** (pin-based functions part)
    - **Validates: Requirements 4.1, 4.3, 4.8, 8.9, 8.10, 8.11, 29.18**
    - _Requirements: 4.1, 4.3, 4.8, 8.9, 14.13_
  - [x] 6.10 Add the publication notice and restricted-area documentation
    - Create `src/pins/forms/publicationNotice.ts` exporting `PUBLICATION_NOTICE` with the exact text of Requirement 10.12, and a unit test that compares the string
    - Add `docs/restricted-areas.md` stating that an empty list is valid, boundaries come only from verified sources through administrator-run migrations, and that the absence of an area does not mean fishing or publication is legally permitted
    - _Requirements: 10.6, 10.7, 10.8, 10.9, 10.12_

- [x] 7. Species register
  - [x] 7.1 Write the species migration
    - Create `species`, `species_aliases` (generated `alias_norm`, `text_pattern_ops` index), `pin_species` (unique `sort_order` 0 to 14, deferrable); no country field; approved species readable, writes by migrations only; no provenance columns
    - _Requirements: 12.1, 12.2, 12.4, 12.5, 12.13, 12.14_
  - [x] 7.2 Implement `search_species` and `set_pin_species`
    - `search_species(p_query, p_lang)` prefix search, case and accent insensitive, approved species only, limit 10, granted to `anon` and `authenticated`; `set_pin_species` for the owner, at most 15, contiguous `sort_order`
    - Wire species into `create_pin`
    - _Requirements: 12.3, 12.5, 12.6, 12.8, 9.4_
  - [x] 7.3 Write the species tests
    - **Property 10: Species prefix search**
    - Test the 15-species limit, `draft` species hidden, unique sort order
    - **Validates: Requirements 12.2, 12.3, 12.4**

- [x] 8. Species seed list preparation
  - [x] 8.1 Draft the species list and provenance file (no import)
    - Compile a hand-curated list of 20 to 30 common Swedish freshwater and coastal fish species with Swedish and English names and aliases
    - Verify each scientific name against Dyntaxa and/or GBIF; record sources and licence terms in `supabase/migrations/<timestamp>_species_seed.sources.md`; add no database columns for provenance
    - Do not create the seed migration or import anything
    - _Requirements: 12.9, 12.10, 12.12, 12.13_

- [x] 9. Gate: owner approval of the species list
  - STOP. Present the 20 to 30 species with scientific names, sources and licences to the owner (D-8, D-26)
  - Do not import the seed until the owner approves the list, or approves a corrected list
  - _Requirements: 12.11_

- [x] 10. Import the approved species seed
  - [x] 10.1 Write the species seed migration
    - Insert only the owner-approved species and aliases (official names also stored as aliases); status `approved`
    - _Requirements: 12.4, 12.9, 12.10_
  - [x] 10.2 Write the seed tests
    - Example tests: seeded count is 20 to 30, every species has aliases, searching for "abb" finds Abborre, every scientific name is unique
    - _Requirements: 12.3, 12.4, 12.9_

- [x] 11. Step D: images schema, favourite copies and self-favourites
  - [x] 11.1 Write the images migration
    - Create `images`, `pin_images`, `storage_deletion_queue` as in design.md, including `images_forward_only` and `pin_images_rules` triggers, the one-open-job unique indexes and the `object_path` check; RLS and column privileges (owner sees own reserved slots only)
    - _Requirements: 17.14, 18.1, 18.2, 18.3, 18.7, 18.8, 18.9, 19.1, 19.2, 20.8_
  - [x] 11.2 Implement `private.retire_image`
    - One retirement mechanism for reference removal, uploader, administrator, privacy and account deletion; lock the image `FOR UPDATE`; set `blocked` with reason, `unreferenced` or `failed`; enqueue `image_purge` with `ON CONFLICT DO NOTHING`; compute `final_pass_after`
    - _Requirements: 19.3, 19.4, 19.6, 19.8, 19.9, 19.10, 19.11, 19.13, 20.3, 20.8_
  - [x] 11.3 Implement `favorite_pin`
    - Per-user lock, copy quota, reject own pin (`own_pin_use_toggle`), private, deleted, copy or non-normal pins; copy fields, species and design snapshot; copy only active slots of active images with `FOR SHARE` lock (`image_unavailable` otherwise); `favorite_count` via trigger
    - _Requirements: 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 14.7, 14.11, 12.7, 13.3, 13.4, 19.12_
  - [x] 11.4 Implement `toggle_own_favorite`
    - Flip `is_favorite` on own normal pins only; no copy, no quota, no `favorite_count` change; reject other users' pins and copies
    - _Requirements: 15.1, 15.2, 15.3, 15.5, 15.6, 15.7, 2.15_
  - [x] 11.5 Complete `delete_own_pin` for favourites and images
    - Handle removal of a Favorite_Copy, retire the pin's image references through `retire_image`, set registry `deleted_at`, keep `pin_registry` rows, keep Favorite_Copies when an original is made private or deleted; create no notification
    - _Requirements: 9.8, 14.10, 16.1, 16.6, 16.7, 18.6_
  - [x] 11.6 Write the favourite and lifecycle property tests
    - **Property 7: Design propagation and snapshot stability**
    - **Property 12: Quotas are separate and count re-creations**
    - **Property 13: Edits, deletions and self-favourite toggles consume no quota** (favourite toggle part)
    - **Property 14: Favourite copy invariants**
    - **Property 15: Only active images are copied**
    - **Property 16: favorite_count equals the real count** (also adds the `favorite_count` meta-test)
    - **Property 17: Self-favourite toggle is an involution**
    - **Property 20: Image lifecycle moves only forward**
    - **Property 22: Reference removal keeps shared files**
    - **Validates: Requirements 8.5, 8.6, 12.7, 13.4, 13.6, 13.7, 14.1, 14.2, 14.3, 14.6, 14.7, 14.9, 14.11, 14.13, 15.1, 15.2, 15.3, 15.5, 15.6, 15.7, 18.5, 18.6, 19.1, 19.2, 19.3, 19.4, 26.1, 29.8**
  - [x] 11.7 Write the step D concurrency tests
    - Favouriting versus deleting the same original serialise; blocking an image versus favouriting a pin that references it never leaves a reference to the blocked image
    - **Property 21: Total removal leaves no references** (parallel part)
    - **Validates: Requirements 19.11, 19.12, 29.4, 29.6**
  - [x] 11.8 Write the deletion-outcome and permission pgTAP tests
    - Cover Baseline 3.4 scenarios: original private, voluntarily deleted, copy deleted, copy readable only by its owner, copy not reportable as a pin, `pin_registry` never deleted; extend the privilege matrix and allow-list for all step C and D tables and functions
    - _Requirements: 14.12, 14.13, 16.1, 16.6, 16.7, 2.8, 2.9, 2.10, 29.7, 29.8_

- [ ] 12. Checkpoint D: pins and favourites review, STOP for owner approval
  - Run all tests and record results; report what was implemented, limitations and manual steps; propose a commit
  - Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 9.x, 10.x, 11.x, 12.x, 13.x, 14.x, 15.x, 16.x_

- [x] 13. Gate: owner permission to install Three.js and start S1
  - STOP. Ask the owner for explicit permission to install Three.js for spike S1 (D-30, Requirement 28.14); S1 may then run in parallel with step C
  - Do not run `npm install three` before approval
  - _Requirements: 27.14, 28.14_

- [x] 14. Spike S1: 20 real 3D pins (isolated in `spikes/3d-pins/`)
  - [x] 14.1 Scaffold the spike and install Three.js
    - Create `spikes/3d-pins/` with synthetic data (20 pins, at most 9 shared geometries, at most 48 materials) that is never shipped and never imported by `src/`
    - Install Three.js only after task 13 was approved; attach to the existing MapLibre 6 map setup without modifying `world-map-foundation` code
    - _Requirements: 28.1, 28.3, 28.4, 28.14_
  - [x] 14.2 Implement approach A: MapLibre custom layer with Three.js in the shared WebGL context
    - Investigate the MapLibre v6 replacement for `map.transform` in custom layers (PV-4)
    - _Requirements: 28.2, 27.5_
  - [x] 14.3 Implement approach B: separate Three.js canvas overlay positioned with `map.project()`
    - _Requirements: 28.2, 27.5_
  - [x] 14.4 Build the measurement harness
    - In-page FPS counter, frame-time and draw-call capture, memory measurement, Chrome DevTools trace instructions, 4x CPU throttling, real-phone run instructions
    - Scenarios: idle, continuous panning, zooming across zoom levels within flat map mode, fast zoom reversals, tilt 0 to 60 degrees (spike only), rotation, placement error (target at most 1 px)
    - _Requirements: 28.5, 28.6, 28.7_
  - [x] 14.5 Verify hide and show around zoom 7 and the mercator check (PV-10)
    - Crossing `PROJECTION_TRANSITION_END` in both directions including fast reversals between 6.9 and 7.1: no pin drawn at zoom below 7, projection fully mercator at zoom 7 with no frame lag, pins appear only after the transition and disappear on the same event, no flicker; no back-of-globe check
    - Check whether MapLibre 6 exposes projection data to custom layers (PV-4)
    - _Requirements: 28.5, 27.6, 27.7, 27.8, 27.9, 27.10, 27.15_
  - [x] 14.6 Write the S1 report
    - Create `spikes/3d-pins/REPORT.md`: FPS, frame times, draw calls and memory for approach A and approach B, the PV-4 and PV-10 results and a recommendation; do not decide for the owner
    - _Requirements: 28.8, 27.4, 27.5_

- [x] 15. Gate: S1 results, STOP for owner decision (decided: approach B, overlay canvas; see spikes/3d-pins/REPORT.md)
  - Present the S1 report. The owner decides the production rendering approach
  - Pre-rendered icons are not introduced without explicit owner approval (D-30, Requirement 27.4); if a verification result would require an architecture or requirement change, report it and stop
  - _Requirements: 27.4, 28.15_

- [ ] 16. Spike E0: image processing (isolated)
  - [x] 16.1 Scaffold the E0 spike
    - Create an isolated spike (for example `spikes/image-processing/`) with real JPEG, PNG, WebP and iPhone HEIC sample files and a local Edge Function that decodes, applies EXIF orientation, resizes to at most 2048 px and re-encodes to WebP without metadata
    - _Requirements: 28.9, 28.10, 17.5_
  - [x] 16.2 Verify limits and assumptions
    - Local Edge Function CPU, memory and bundle limits (PV-1); signed upload URL lifetime (PV-3); wall-clock limit shorter than the processing lease (3 minutes since D-40); `upsert: false` prevents overwrites
    - _Requirements: 28.10, 28.11, 17.8_
  - [ ] 16.3 Write the E0 report (draft in spikes/image-processing/REPORT.md; iPhone HEIC verification pending the owner's sample photos)
    - Create the report with results per format and per limit; if HEIC cannot be processed, list alternatives without changing any requirement
    - _Requirements: 28.12, 28.15_

- [x] 17. Gate: E0 results, STOP for owner decision
  - Decided (D-39): client-side downscaling to at most 2048 px, HEIC decoded in the browser, server rejects larger or corrupt files. Task 16.3 stays open for the real iPhone HEIC verification (PV-1); PV-14 decided by D-40 (2048 px kept, 3-minute lease, at most one automatic retry); cloud CPU/memory verification postponed until before publishing
  - Present the E0 report. If HEIC fails, report the problem and alternatives; the image requirements are not changed without owner approval (D-29, Requirement 28.12)
  - _Requirements: 28.12, 28.15_

- [x] 18. Step E: upload pipeline, storage, deletion queue and reconciliation
  - [x] 18.1 Create the buckets, Storage policies and read helpers
    - Private buckets `pin-images` and `uploads-raw` (10 MB limit, JPEG, PNG, WebP, HEIC); `private.can_read_pin`, `private.can_read_image`; select policy for `pin-images`; no write policies for `anon` or `authenticated`; no read policy on `uploads-raw`
    - _Requirements: 21.1, 21.2, 21.3, 21.4, 21.5, 21.8_
  - [x] 18.2 Implement `request_upload` and the service-role image functions
    - `request_upload` (owner check, lowest free slot 0 to 6, `image_limit_reached`), `claim_image_processing` (token, 3-minute lease; new token only when the previous lease has ended or expired; `processing_in_progress`; `already_active` for idempotent retries), `activate_image`, `fail_image`, `release_image_processing` limited to `service_role`
    - _Requirements: 17.1, 17.2, 17.3, 17.7, 17.9, 17.23, 17.25, 17.26, 2.3, 2.9, 18.7, 18.9_
  - [x] 18.3 Implement the `process-upload` Edge Function
    - Verify JWT and uploader; magic-byte check; read header dimensions before decoding; reject longest side > 2048 px (`image_too_large`) and corrupt input (`image_invalid`); no server downscaling; EXIF orientation if still present; WebP without EXIF or GPS; write to `pin-images/{image_id}/{token}.webp` with `upsert:false` only if at least 60 s of lease remain; activate; on failure call `fail_image`; schedule raw-file cleanup
    - At most one automatic retry after a transient failure (D-40); permanent errors call `fail_image`, transient errors call `release_image_processing`; HEIC is decoded in the Web_Client (D-39)
    - _Requirements: 17.4, 17.5, 17.6, 17.7, 17.8, 17.9, 17.11, 17.13, 17.18, 17.19, 17.20, 17.21, 17.22, 17.23, 17.24, 17.27, 17.28, 20.12_
  - [x] 18.4 Implement the deletion queue worker
    - `claim_deletion_jobs` (`FOR UPDATE SKIP LOCKED`, `locked_until`), `finish_deletion_job`, `refuse_deletion_job`, the `storage-worker` Edge Function and `pg_cron` tick; job types `raw_cleanup`, `image_purge`, `artifact_cleanup` with the precondition table, idempotent deletes, growing back-off, alert after 10 attempts, completion only at or after `final_pass_after`
    - _Requirements: 20.1, 20.2, 20.3, 20.4, 20.5, 20.6, 20.7, 20.8, 20.9_
  - [x] 18.5 Implement the `storage_alerts` writers
    - Create `storage_alerts` and `private.raise_storage_alert` with detail sanitisation (500 characters, token-like strings redacted); no API grants; finishing a job resolves its alerts
    - _Requirements: 20.2, 20.7, 20.11, 20.13, 20.20_
  - [x] 18.6 Implement reconciliation and abandoned uploads
    - `private.reconcile_storage()` daily (files older than 24 h; classification table; unknown image id raises an alert and deletes nothing; resolves `unknown_image_object` alerts) and the 15-minute `abandoned-uploads` job for `pending` images older than 3 hours
    - _Requirements: 17.10, 20.10, 20.11, 20.13_
  - [x] 18.7 Implement image removal functions
    - `remove_image_from_pin`, `delete_image_everywhere` (uploader only, `blocked_reason = uploader`, `not_owner` otherwise), and the "delete these photos everywhere" option of `delete_own_pin`; none creates a notification
    - _Requirements: 9.10, 18.4, 18.5, 19.5, 19.6, 19.7, 30.17_
  - [x] 18.8 Write the Storage policy tests
    - Owner, other user and Guest reads of `pin-images`; no read of `uploads-raw`; no client writes; signed URL and cache settings checked as configuration examples
    - _Requirements: 21.1, 21.2, 21.3, 21.4, 21.5, 21.6_
  - [x] 18.9 Write the image limit and concurrency tests
    - **Property 19: A pin never holds more than seven images**
    - Concurrency script: 8 parallel upload requests reserve exactly 7 slots; a copy with 5 inherited images and 3 parallel uploads accepts exactly 2
    - **Validates: Requirements 17.3, 18.1, 18.2, 29.2, 29.3**
  - [x] 18.10 Write the queue and reconciliation property tests
    - **Property 23: Final-pass time**
    - **Property 24: Deletion job preconditions**
    - **Property 25: Reconciler classification**
    - **Validates: Requirements 20.3, 20.4, 20.5, 20.6, 20.7, 20.10, 20.11, 20.13**
  - [x] 18.11 Write the removal and race tests
    - **Property 21: Total removal leaves no references** (uploader removal, administrator removal and account deletion reasons; parallel with favouriting)
    - Concurrency script: activation versus "Delete image everywhere" and versus pin deletion leave no mixed state or orphan file after the final pass; two `process-upload` calls activate once; two workers never process one job twice
    - **Property 43: interrupted runs, retries with unknown first outcome and concurrent calls activate at most once and leave no stuck processing state or orphaned DB rows/files**
    - **Validates: Requirements 16.3, 16.4, 16.5, 19.6, 19.8, 19.11, 19.12, 29.4, 29.5**
  - [x] 18.12 Write the integration tests for `process-upload`
    - One to three real examples (JPEG, PNG, WebP, plus HEIC if approved) verifying the output is WebP of at most 2048 px with no EXIF or GPS; worker tick with cron; raw file deleted after processing
    - _Requirements: 17.5, 17.6, 17.11, 20.9_

- [ ] 19. P2/P3: shared Pin_Renderer and Pin Creator v1
  - [x] 19.1 Implement the renderer-independent pure modules
    - `computePinLayout(design)` (bounding boxes after rotation, bottom-up stacking with `gapAbove`, centring on the Y axis), `flameLevel(popularity)`, geometry cache (at most 9) and material cache (at most 48)
    - _Requirements: 7.5, 7.6, 26.2, 26.3_
  - [x] 19.2 Write the layout property test
    - **Property 4: Pin layout stacks shapes on the common axis**
    - **Validates: Requirements 7.5, 7.6**
  - [ ] 19.3 Write the flame level property test
    - **Property 30: Flame level mapping**
    - **Validates: Requirements 26.2, 26.3**
  - [ ] 19.4 Implement the shared Pin_Renderer
    - Implement the `PinRenderer` interface from design.md with approach B (separate Three.js canvas above MapLibre, owner decision after S1); `setPins`, `setEnabled`, `invalidate`, `renderPreview`, `dispose`; padlock for private pins and flames; redraw on demand only, no continuous loop; renderer failure falls back to a map without 3D pins
    - Approach B requirements: clicks and taps on 3D pins work (own hit testing); the canvas never blocks panning or zooming (`pointer-events: none`, input handled through the map); positions stay in sync with the map (`map.project()` in the `render` event); resizes, device pixel ratio and mobile layouts are handled; at most 20 visible pins; pins only at `zoom >= PROJECTION_TRANSITION_END` (7)
    - The S1 pin appearance is a test design only; follow-up: single long frames during fast zoom reversals with a cold tile cache (no map optimisation now)
    - Install nothing new beyond the Three.js already approved
    - Style C made permanent (owner decision); softer map lighting; static screen-space padlock; temporary switch removed.
    - _Requirements: 27.1, 27.2, 27.5, 27.11, 27.12, 27.13, 8.7, 8.8, 7.9_
  - [ ] 19.5 Implement the Pin Creator v1 editor
    - Create `src/pin-creator/`: nine shapes, 48 palette colours, 1 to 3 shapes, sizes S/M/L, X and Y rotation in 15 degree steps (no Z), stacking order change, gap choice, rotatable preview using the shared renderer
    - Open: no UI for changing the stacking order (up/down arrows removed by owner decision; internal support remains; drag-and-drop possible later). Tap-to-select of 3D shapes has automated tests; full manual verification pending.
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.7, 7.8, 7.9, 7.11_
  - [x] 19.6 Wire saving and design propagation
    - Save the design to `user_pin_designs` only if valid (client validation plus database CHECK); show the new design on all normal pins of the user through the existing owner-info path; component tests with a mocked Supabase client
    - _Requirements: 7.10, 8.5, 29.10_
  - [ ]* 19.7 Write renderer smoke tests with a mocked WebGL context
    - Check that disabling the renderer stops per-frame work and that preview disposal releases resources
    - _Requirements: 27.11, 27.12_

- [ ] 20. Step F: reports, moderation, notifications and account deletion
  - [ ] 20.1 Verify the `amr` claim format (F-verification, PV-2)
    - In the local Supabase version, determine the format of the authentication-method claim after `signInWithPassword` and how its age is read; record the result in `supabase/docs/pv2-amr.md`
    - If the result requires a change to the 300-second re-authentication rule, report to the owner and stop
    - _Requirements: 22.1, 28.13, 28.15_
  - [ ] 20.2 Write the moderation tables migration
    - Create `reports` (three guest CHECK constraints, `reporter_id` on delete set null), `moderation_actions`, `moderation_action_items` with `BEFORE UPDATE OR DELETE` triggers that raise and no grants, and `moderation_batch_groups`
    - _Requirements: 2.18, 24.9, 24.10, 24.11, 25.4, 25.6_
  - [ ] 20.3 Implement guest report tickets and `submit_report`
    - Create `guest_report_tickets`, `issue_guest_report_ticket` (advisory lock; 5 per 60 minutes and 20 per rolling 24 hours per IP hash; `quota_exceeded`), and `submit_report` (logged-in reasons; Guest reasons `illegal` and `privacy`, contact email required; ticket consumed atomically, 10-minute expiry, `invalid_ticket`; description at most 1000; status `open`; returns `(report_id, received_at)`)
    - Create the `purge-guest-report-data` cron job (tickets after 24 hours; guest contact email 30 days after closing)
    - _Requirements: 23.1, 23.2, 23.4, 23.5, 23.6, 23.7, 23.8, 23.9, 23.11, 23.12, 23.13, 23.14, 23.15, 2.2, 2.10_
  - [ ] 20.4 Implement the `submit-guest-report` Edge Function
    - Verify the Turnstile token server-side; compute `HMAC-SHA256(ip, REPORT_IP_SALT)`; call `issue_guest_report_ticket` and `submit_report`; failures return `invalid_ticket` without revealing which check failed; no raw IP is stored or logged
    - _Requirements: 23.3, 23.4, 23.12, 23.13, 1.4, 1.5_
  - [ ] 20.5 Implement admin report functions
    - `admin_list_reports`, `admin_dismiss_report` (status `dismissed`, logged with reason, no notification); each calls `assert_admin`; readable only through RPCs
    - _Requirements: 24.3, 24.4, 24.5, 24.9, 24.11, 30.18_
  - [ ] 20.6 Implement notifications
    - Create `user_notifications` with the CHECK and unique constraints from design.md, `private.notify` (the only writer; conflict handling for single and bulk rows; name truncated to 80 characters), `list_my_notifications`, `mark_notification_read` (`first_read_at = coalesce(...)`), the `purge-read-notifications` daily cron job; RLS select policy `recipient_id = auth.uid() and visible_at is not null`; no direct writes
    - _Requirements: 30.1, 30.11, 30.19, 30.20, 30.21, 30.22, 30.23, 30.24, 30.25, 30.28, 30.31, 2.11, 2.19_
  - [ ] 20.7 Implement `admin_remove_pin`
    - Collect recipients and name snapshots before deleting; notify the original owner (if the account exists) and each copy owner (name of their own copy); delete the original and all copies; retire images uploaded to the original through total removal; set `admin_removed_at`; log with reason; all in one transaction
    - _Requirements: 16.2, 24.6, 24.7, 24.8, 24.9, 30.2, 30.3, 30.4, 30.7, 30.12, 30.14, 30.28, 30.29, 30.32_
  - [ ] 20.8 Implement `admin_remove_image`
    - Total removal with `blocked_reason` `admin` or `privacy_request`; log; notify only `images.uploader_id` when that account exists; the pin-removal notification takes priority through the unique key
    - Final integration tests for this function are listed under 20.16 (see TODO in supabase/tests/property/imageRaces.test.ts)
    - _Requirements: 16.3, 19.8, 19.9, 24.9, 30.5, 30.6, 30.7_
  - [ ] 20.9 Implement bulk privatisation
    - `admin_list_public_pins_in_zone` (pages of at most 500), `admin_privatize_pins` (at most 500 ids, server re-verification, skipped pins reported, one `moderation_actions` row per batch with item rows and previous visibility, shared `batch_group_id`, `batch_group_finalized`, hidden notification count increments in the same transaction), `admin_finalize_bulk_privatization`, and the `finalize-stale-bulk-groups` cron job (24 hours idle); no undo; no quota consumed
    - _Requirements: 25.1, 25.2, 25.3, 25.4, 25.5, 25.6, 25.7, 25.9, 30.8, 30.9, 30.10, 30.13_
  - [ ] 20.10 Implement account deletion
    - `private.prepare_account_deletion` (one transaction: record `deletion_requested_at`, total removal of the user's uploaded images with reason `account_deleted`, delete pins and copies, purge activity log, clear reporter and admin references, keep `pin_registry` rows with `owner_id` cleared); `delete-account` Edge Function (password `amr` entry at most 300 s old per the PV-2 result, `reauthentication_required`, then `auth.admin.deleteUser`); hourly retry cron job; no administrative notification
    - Required before public launch (D-45); see also task 30.5. Local development accounts and a bounded test demo are exempt until then
    - _Requirements: 22.1, 22.2, 22.3, 22.4, 22.5, 22.6, 22.7, 22.8, 22.9, 16.5_
  - [ ] 20.11 Write the report and guest ticket tests
    - **Property 29: Guest report tickets are single-use, expiring and rate-limited**
    - Concurrency script: 10 parallel ticket requests from one IP hash issue exactly 5; two parallel `submit_report` calls with one ticket give one report; no raw IP stored anywhere; logged-in users not limited
    - **Validates: Requirements 23.1, 23.2, 23.3, 23.4, 23.5, 23.6, 23.12, 23.13, 23.15, 29.20**
  - [ ] 20.12 Write the admin permission matrix tests
    - Every admin function rejects `anon`, a normal user and an Admin with `aal1`; accepts an Admin with `aal2`; moderation logs cannot be updated or deleted; extend the allow-list meta-tests with all step F functions
    - _Requirements: 2.17, 2.18, 24.3, 24.4, 24.10, 29.7, 29.8_
  - [ ] 20.13 Write the pin and image removal notification tests
    - **Property 36: At most one notification per recipient per logical action**
    - **Property 37: Pin removal notifies exactly the affected owners**
    - **Property 38: Pin-name snapshot rules** (database part)
    - **Validates: Requirements 30.2, 30.3, 30.4, 30.5, 30.6, 30.7, 30.11, 30.16, 30.28, 30.29, 30.32, 30.33, 29.11, 29.13, 29.14, 29.22**
  - [ ] 20.14 Write the bulk and no-notification tests
    - **Property 39: Bulk notification count equals privatised pins** (three-batch group, finalisation, rolled-back batch, batch after finalisation rejected, stale finalisation)
    - **Property 40: User actions and dismissals create no notification**
    - Concurrency script: two parallel bulk batches of one group give the exact summed `pin_count`
    - **Validates: Requirements 25.1, 25.2, 25.3, 25.4, 25.5, 25.9, 30.8, 30.9, 30.10, 30.13, 30.17, 30.18, 29.12, 29.15**
  - [ ] 20.15 Write the notification retention and isolation tests
    - **Property 41: Read-once retention**
    - **Property 42: Notification isolation**
    - Moderation logs unchanged by cleanup and by account deletion; hidden rows invisible to the recipient
    - **Validates: Requirements 30.1, 30.19, 30.20, 30.21, 30.22, 30.23, 30.24, 30.25, 29.16, 29.17, 2.19**
  - [ ] 20.16 Write the account deletion tests
    - **Property 27: Re-authentication freshness**
    - **Property 28: Account deletion outcome**
    - Includes the final integration tests for admin image removal and account deletion with the storage pipeline (step E covered these reasons only through private.retire_image; see TODO in supabase/tests/property/imageRaces.test.ts)
    - **Validates: Requirements 16.5, 16.6, 16.7, 22.1, 22.2, 22.3, 22.4, 22.6, 22.8, 22.9**

- [ ] 21. Checkpoint F: moderation and account deletion review, STOP for owner approval
  - Run all tests, including the concurrency script; record results; report what was implemented, limitations and manual verification steps; propose a commit
  - Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 22.x, 23.x, 24.x, 25.x, 29.x, 30.x_

- [x] 22. Z1 precondition: task list approved by the owner (no stop)
  - The owner approved this task list in the tasks review, which satisfies Requirement 28.23; no separate stop before Z1. Z1 still needs the pin schema from steps C and D and uses the decided test conditions (D-36)
  - _Requirements: 28.23_

- [ ] 23. Spike Z1: map-zone selection comparison (isolated in `spikes/map-zones/`)
  - [ ] 23.1 Scaffold the spike and the synthetic data generator
    - Create `spikes/map-zones/` and a separate local schema `spike_zones` that is never part of `supabase/migrations/`
    - Generate seeded data sets of 1,000, 10,000 and 100,000 pins (public, private, favourite copies and self-favourites; dense clusters, sparse regions, worldwide scatter; Zipf-like popularity)
    - _Requirements: 28.16, 28.20, 28.26_
  - [ ] 23.2 Implement candidate A: geographic zones in the database
    - Grid snapping with a calibratable test cell formula, top pin per cell by `(popularity desc, pin_id asc)`, at most 20 representatives, species aggregates, permission and filter rules applied inside the function
    - _Requirements: 28.17, 28.22, 26.4, 26.5, 26.6_
  - [ ] 23.3 Implement candidate B: viewport-based selection
    - Database returns permitted candidates with filters and a hard cap with a `truncated` flag; the client divides the visible map into 20 screen cells adapted to viewport size and aspect ratio and picks the most popular permitted pin per cell
    - _Requirements: 28.18, 28.22_
  - [ ] 23.4 Implement candidate C: hybrid
    - Database returns a limited, geographically spread candidate set (candidate count as a tuning parameter); the client projects and distributes candidates over 20 viewport cells
    - _Requirements: 28.19, 28.22_
  - [ ] 23.5 Build the scenario runner and metrics
    - Scenarios: dense and sparse areas, zoom levels 7, 9, 11, 14, 16 and 18, fast zoom 7 to 18 to 7, screen sizes 1920x1080, 1366x768, 820x1180 and 390x844, panning, category mixtures (Guest, logged-in, public only, private only, favourites only, combinations)
    - Metrics: response time, database load (`pg_stat_statements`, `EXPLAIN (ANALYZE, BUFFERS)`), data transfer, visual distribution, stability (flicker, churn, jumps), Popularity priority against an oracle, scalability, implementation complexity; permission check fails any candidate that returns a forbidden id
    - _Requirements: 28.20, 28.21, 28.22, 28.26, 26.8, 26.9, 26.10_
  - [ ]* 23.6 Run the optional 1,000,000-pin database scalability probe
    - Run only if the 100,000-pin results suggest it is motivated; collect database metrics only
    - _Requirements: 28.26_
  - [ ] 23.7 Write the Z1 report
    - Create `spikes/map-zones/REPORT.md` with candidates against metrics per scenario group, raw results as JSON in `spikes/map-zones/results/`, a recommendation and open trade-offs; the report presents results and does not decide
    - _Requirements: 28.21, 28.24_

- [ ] 24. Gate: Z1 results, STOP for owner decision on the zone method
  - Present the Z1 report. The owner chooses the method (database-side, viewport-based or hybrid), weighing performance, visual quality, stability and scalability (D-27)
  - Step G does not start until the owner has chosen; the chosen method is not replaced without approval (Requirements 26.16, 28.25). Report any result that would require a requirement change before changing it
  - _Requirements: 26.15, 26.16, 28.24, 28.25, 28.15_

- [ ] 25. Step G: map zones (method chosen after Z1)
  - [ ] 25.1 Implement the chosen map-zone method
    - Implement the owner-chosen method (database function and/or client module); fix the final function names and signature; update the allow-list wording and meta-tests; grant to `anon` and `authenticated` as the chosen interface requires
    - Honour the invariants: at most 20 representatives, popularity priority, ties by ascending `pin_id`, finer areas when zooming in, no distance clustering, server-side permission and filter application, public-only species aggregation
    - _Requirements: 26.4, 26.5, 26.6, 26.7, 26.10, 26.11, 26.12, 26.13, 26.14, 2.2, 2.10_
  - [ ] 25.2 Write the representative priority property test
    - **Property 31: Representatives are bounded and prioritised by popularity**
    - **Validates: Requirements 26.4, 26.5, 26.6, 26.7**
  - [ ] 25.3 Write the permission and filter property test
    - **Property 32: Representatives never exceed the caller's permissions or filters**
    - **Validates: Requirements 26.8, 26.9, 26.10**
  - [ ] 25.4 Write the species aggregation property test
    - **Property 33: Zone species come from public normal pins only**
    - **Validates: Requirements 26.11**
  - [ ] 25.5 Write the map-zone pgTAP tests
    - `anon` access, Guest sees only public normal pins, other users' private pins and copies never appear, filters combine freely, favourite copy and original may both appear
    - _Requirements: 26.8, 26.9, 26.10, 26.13, 26.14, 29.7_

- [ ] 26. Step H: frontend
  - [ ] 26.1 Create the Supabase client and the authentication UI
    - `src/supabase/` typed client (mockable); `src/auth/` registration (email, password, username sent as `options.data.username` in `supabase.auth.signUp`, required by the sign-up trigger; see `supabase/docs/local-testing.md`), login, verification notice, password reset, re-authentication dialog; no email-change UI
    - _Requirements: 3.1, 3.6, 3.7, 3.9, 29.10_
  - [ ] 26.2 Implement flat map mode detection and the pin layer controller
    - `src/pins/layer/flatMapMode.ts` with `isFlatMapMode(zoom)` and `useFlatMapMode(map)` reading `PROJECTION_TRANSITION_END` from `src/config/mapConstants.ts` (no literal zoom number); controller requests representatives only in Flat_Map_Mode, aborts in-flight requests and discards late responses through a generation counter, calls `renderer.setEnabled`; attach through `MapContext` without changing `MapLibreContainer`
    - Map filter flags: all permitted categories enabled by default for verified logged-in users, combinable, not persisted
    - _Requirements: 26.8, 26.9, 26.17, 27.1, 27.6, 27.7, 27.8, 27.9, 27.10, 27.15, 5.7_
  - [ ] 26.3 Write the flat map mode tests
    - **Property 34: Pins and zone requests exist only in Flat_Map_Mode**
    - Unit tests of `isFlatMapMode` at zoom 0, 4.99, 6.99, 7 and 18 using the constant, and a mocked-map test that both map themes keep the projection expression
    - **Validates: Requirements 26.17, 27.6, 27.7, 27.8, 27.9**
  - [ ] 26.4 Build the pin forms
    - `src/pins/forms/`: create and edit, map-click placement and explicit GPS request only (no background tracking), visibility, permit fields, `restricted_area` and quota error messages, `PUBLICATION_NOTICE` shown when creating a public pin or changing a pin to public
    - _Requirements: 9.1, 9.2, 9.4, 9.5, 9.6, 9.7, 10.12, 13.1, 29.10_
  - [x] 26.5 Build species autocomplete
    - `src/pins/species/` using `search_species`, maximum 15 chips
    - Seam (Fish Compendium foundation): `src/species/` holds the reusable `FishCard` (+ `FishIllustration` image slot), `SpeciesDetail` and `useSpeciesNavigation`, and the `FishCompendium` panel. A pin's species are referenced by `species_id` only. The big pin popup is not built yet; it will reuse `FishCard`, and `SpeciesDetail` with `useSpeciesNavigation` to switch its content to a species detail with a back button.
    - _Requirements: 12.3, 12.5_
  - [ ] 26.6 Build the image gallery
    - `src/pins/gallery/`: client-side decode, orientation and downscale to at most 2048 px before upload (the full-size original is never uploaded), including HEIC decoded in the browser (natively in Safari, otherwise a lazily loaded WASM decoder); slots 0 to 6, local preview of pending uploads, "processing" slots for the owner, failed state, remove reference, "Delete image everywhere" confirmation, batch signed read URLs with 10-minute validity, delete-pin choice about shared photos
    - Stage 1 done (owner approved): photos in the create form with client-side downscaling, sequential upload with per-photo status and retry, visibility choice and Make public/private in the info card, own pins via list_own_pins, thumbnail row with one batch of signed URLs. Still open in 26.6: remove reference, Delete image everywhere confirmation, delete-pin UI, adding photos to an existing pin, slot reorder, HEIC WASM decoder (needs owner approval, PV-1).
    - Open follow-up: automatically re-sign signed image URLs during longer viewing (e.g. on image load error or shortly before expiry); re-signing re-checks access.
    - Open follow-up: assess a shorter signed URL validity and Cache-Control max-age (requires changing Requirement 21.6 first; a lower max-age applies only to new uploads).
    - Open security limitation (D-42, not finally solved): signed URLs already issued, and cached copies, stay usable for up to 10 minutes after the original pin is made private; new unauthorised requests are blocked immediately (Requirement 21.7).
    - Open follow-up (D-47): the historical local test debris (active images without files) makes the daily reconcile-storage job raise recurring missing-file storage alerts; no cleanup now.
    - _Requirements: 9.10, 17.12, 17.14, 17.15, 17.16, 17.17, 19.5, 21.6_
  - [ ] 26.7 Build the favourites UI
    - `src/pins/favorites/`: favourite and unfavourite, confirmation before removing a copy, "My favourites" list of copies and self-favourites, report action for pins and images
    - _Requirements: 14.10, 14.14, 15.4, 23.9_
  - [-] 26.8 Build the profile and settings UI
    - `src/profile/`: public profile via the profile RPCs (username, personal pin, public pins, favourite total, link from each public pin), username change, settings (default visibility, map style Original/Classic, background theme lake and deep_sea drawn dark and subdued)
    - _Requirements: 4.1, 4.2, 4.8, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6_
    - M1 backend done: published_at (D-49), profile pin/image/favourite RPCs; M2 data layer and navigation, M3 profile UI with placeholder card areas (D-50), M4 mini-maps after Beautifier, M5 favourites panel and gallery UI remain.
    - M2 done: `ProfileBackend` (+ `listOwnPins` filters/fields, one-call image signing), `src/profile/useProfileData.ts`, `ProfileNavigationProvider` (`profileViewAvailable` false until M3 passes `renderView`), popup favourite count from `get_pin_owner_info`, creator link only when the view exists, shared "View on Map" bridge (`src/map/`); remaining M3, M4 (after Beautifier, D-50), M5.
    - M3 dependency (owner decision): add `get_public_profile_by_id(p_user_id uuid)` as a bounded part of M3, so public profiles can be opened directly by stable user id without a username hint. It reuses the existing visitable-owner and profile rules (D-34) and returns only what get_public_profile already exposes (username, design, user id); no account enumeration.
    - M3 done: migration `20261121097000_get_public_profile_by_id.sql` (+ pgTAP 00961, allow-list), `ProfileBackend.getPublicProfileById`, profile view in `src/profile/` (`ProfileView`/`ProfileParts`/`ProfilePanel`/`ProfileHost`, `profile.css` with `--pf-*` tokens, README) with reserved placeholders for mini-maps (D-50), My favourites and Photos; My Profile opens it when signed in, the popup's creator link now opens profiles by id. Remaining: M4 mini-maps, M5 favourites panel and gallery, username change and settings.
    - Open: oxlint warning `set-state-in-effect` in src/components/MainMenuOverlay.tsx (hand-over from the sign-in panel to the profile after sign-in); not investigated yet.
    - M4 (real mini-maps) stays deferred until after the Beautifier stage (D-50); profile cards keep their reserved placeholder area. M5 (My favourites panel and profile gallery) remains open.
  - [ ] 26.9 Build the notifications UI
    - `src/notifications/`: bell with unread count, list, mark as read; text built from `kind`, `reason_code`, `pin_count` and `pin_name_snapshot`; the snapshot is rendered only as a plain text node; add a lint rule forbidding `dangerouslySetInnerHTML` in this folder
    - **Property 38: Pin-name snapshot rules** (rendering part: any snapshot string, including markup, appears as literal text)
    - **Validates: Requirements 30.28, 30.30, 30.32, 29.22**
    - _Requirements: 30.15, 30.30, 30.32, 30.33_
  - [ ] 26.10 Write the frontend component tests
    - With a mocked Supabase client: auth forms and verification notice, pin forms and the exact publication notice, species autocomplete, gallery states, favourites confirmation, profile and settings, notification bell, user-facing text in English
    - _Requirements: 29.10, 10.12, 3.6, 14.10, 17.12_
  - [-] 26.11 Build the reusable pin popup (D-48)
    - `src/pins/popup/`: data/logic hook `usePinPopupData(pinId)` plus presentational `PinPopupView` and sub-views (header, 3D pin slot, info, notes, gallery strip, fish row, species view) with plain props; one stylesheet with CSS custom properties; short README (presentation files, logic files, dependencies, integration points)
    - Layout per product spec §10: animated owner pin left, text right, owner-only private note, gallery (max seven) with larger view, fish cards switching to species view with back button, favourite count for public pins; desktop hover preview and click, mobile tap preview then tap to open, outside tap closes preview, X closes popup, mobile landscape works
    - Reuse `renderPreview`, `FishCard`, `SpeciesDetail`, `useSpeciesNavigation`, `PinImagesProvider`, `PhotoViewer`, `PinVisibilityControl`, OwnDesign context, `get_pin_owner_info`, `delete_own_pin`; owner-only edit and delete controls with explicit delete confirmation (D-41); no placeholder controls
    - Open the same panel from map, profiles and favourite lists
    - Done (owner approved): popup layout per the owner's sketch (3D pin section left; name, creator, permit; separate Description and owner-only Private notes boxes; thumbnail strip with a grid gallery window of all images; horizontally scrollable fish row when more than 3 species; species view with Back), working owner edit dialog behind the pencil (name, permit, description, private notes, species, visibility for normal pins; copies cannot be published), delete bin with confirmation (D-41). Make public / Make private moved into the edit dialog.
    - Open: favourite count (layout slot exists; needs a client-readable source, e.g. favorite_count from get_pin_owner_info — requires a migration) and favouriting/un-favouriting from the popup.
    - Open: image management on existing pins (add, remove, reorder photos; Delete image everywhere) and other owner functions (position editing, permit_info) — see task 26.6.
    - Open (Beautifier, D-48): fish card text wraps poorly on narrow screens; final visual design of the popup is left to the Agent Gimp Beautifier stage.
    - _Requirements: 31.1, 31.2, 31.3, 31.4, 31.5, 31.6, 31.7, 31.8, 31.9, 31.10, 31.11, 31.12, 31.13, 31.14, 31.15, 31.16, 31.17, 31.18, 31.19, 31.20_

- [ ] 27. Step L: storage-alert admin overview (late, must not delay the pin system)
  - [ ] 27.1 Implement the storage-alert admin RPCs
    - `admin_list_storage_alerts(p_status, p_after, p_limit)` (statuses unresolved, unreviewed, reviewed, resolved; at most 100 rows) and `admin_mark_storage_alert_reviewed` (sets `reviewed_at` and `reviewed_by` once; never sets `resolved_at`; deletes no file); both call `assert_admin`
    - _Requirements: 20.13, 20.14, 20.15, 20.16, 20.20_
  - [ ] 27.2 Build the storage-alert admin page
    - `src/admin/StorageAlerts`: table of type, time, status and error detail; mark-reviewed action; manual refresh button only (no polling, email, push or real-time channel); behind MFA login
    - _Requirements: 20.14, 20.17, 20.18, 20.19_
  - [ ] 27.3 Write the storage-alert tests
    - **Property 26: Storage alert review never resolves or deletes**
    - Admin RPCs reject `anon`, users and Admins without MFA; component test for the manual refresh and mark-reviewed flow
    - **Validates: Requirements 20.14, 20.15, 20.16, 20.17, 29.21**

- [ ] 28. Pre-launch GDPR review (separate documented task, D-31)
  - [-] 28.1 Prepare the GDPR review document
    - Create `docs/gdpr-review.md` with an inventory derived from the implemented schema: personal data stored, Favorite_Copies retained after the original owner deletes content or the account, image handling, account deletion, retention periods (notification pin-name snapshots up to 30 days after reading, IP hashes 24 hours, guest contact emails 30 days after closing)
    - Mark the review as an owner task that must be completed before public deployment with real users' personal data; it does not block local development; the current solution stays until the review says otherwise
    - Also review the preliminary D-44 retention periods (completed deletion jobs 30 days, resolved storage alerts 90 days, closed reports 90 days, moderation logs 12 months, image tombstones 30 days) and the D-41 to D-47 outcomes for security, data protection and legal obligations (task 30)
    - _Requirements: 22.10, 22.11, 16.8_

- [ ] 29. Final checkpoint: full test pass, STOP for owner approval
  - Run `npm test`, `npm run test:db`, `npm run test:db:pgtap`, the concurrency script, `npx tsc -b` and `npm run lint`; record results
  - Report the final state, results, remaining limitations (Known Limitations in requirements.md), the open pre-launch items (GDPR review, storage strategy) and manual verification steps; propose a final commit
  - Open from step E: bundle the codec WASM locally with the process-upload function instead of fetching it from jsDelivr at cold start (SHA-256 pinned for now)
  - Open from step E: verify Edge Function CPU (2 s) and memory (256 MB) limits for process-upload in the Supabase cloud before publishing (D-40; local timings do not prove the cloud limit)
  - Open from step E: decide and implement an upload quota or other abuse limit for request_upload before public launch (no upload quota exists today)
  - Ensure all tests pass, ask the user if questions arise.
  - _Requirements: all_

- [ ] 30. Deletion and retention alignment (D-41 to D-47)
  - Added after the approval of D-41 to D-47. Existing task numbers and checkbox states are unchanged. See design.md, section Deletion and Retention Decisions (D-41 to D-47), for the current implementation deviations. Each sub-task changes code or migrations only after the owner starts it.
  - Priority high, with the coming image-handling work
  - [x] 30.1 Make delete_own_pin remove images everywhere (D-41)
    - Drop the p_delete_images_everywhere parameter and its keep-images semantics; deleting an original pin retires its images through Total_Removal, deletes the files and leaves Favorite_Copies with text, position and species only; update the Web_Client confirmation text (no extra photo choice) and the tests that assume the old behaviour
    - _Requirements: 9.14, 16.9, 19.14, 14.15_
  - [x] 30.2 Restrict private.can_read_image to readable original pins (D-42)
    - Require that the image's original pin is readable by the caller, so owners of Favorite_Copies lose access when the original is private or deleted and regain it when the original is public again; keep the Storage policy on the same function; add pgTAP tests for the owner, a copy owner, a Guest and the public-private-public cycle
    - _Requirements: 14.15, 16.10, 21.9, 21.2_
  - [x] 30.3 Clear uploader_id on image retirement where safe (D-43)
    - In private.retire_image, clear images.uploader_id once deletion no longer needs it (keep it while the administrator notification of Requirement 30 needs it); add tests
    - _Requirements: 19.15_
  - [x] 30.4 Strip user ids from storage_alerts.detail (D-44)
    - Remove {uploader_id} and other personal data from alert and log texts raised by the storage functions; keep {image_id}; add a test that scans produced alert details
    - _Requirements: 20.13, 20.21_
  - Priority medium, with account deletion and moderation (step F)
  - [ ] 30.5 Complete account deletion per D-45 (linked to task 20.10)
    - Implement together with 20.10: after account deletion no image stays ctive, no image file stays reachable and Favorite_Copies and technical references follow D-41 to D-44; verify with the account deletion tests of 20.16
    - _Requirements: 22.12, 22.13, 22.3, 22.9, 16.5_
  - [ ] 30.6 Add a safety-net job for active images without slots
    - Scheduled job that retires ctive images without any slot after a grace period longer than the activation window, with an alert on each hit; add a test
    - _Requirements: 22.12, 19.3_
  - [ ] 30.7 Clear registry owner_id at deletion and define registry tombstones (D-43)
    - Clear pin_registry.owner_id when a pin is deleted (not only at account deletion); reduce the row to id, deleted_at and admin_removed_at as the minimal tombstone; add tests
    - _Requirements: 16.12, 22.14, 16.6_
  - [ ] 30.8 Add retention for reports and moderation logs (D-44)
    - Cron jobs: delete closed reports 90 days after closing and minimised moderation log data after 12 months; never touch open cases; moderation logs stay protected against unauthorised change or manipulation (Requirement 2.18 still rejects any other update or delete); the only exception is narrow, tested and usable solely by the controlled, scheduled purge after the decided retention period (D-44), with regard to any legal obligation to retain longer, and is not a general exception to the log's immutability (check of task 20.12 updated)
    - _Requirements: 23.16, 24.13_
  - Priority lower, before public launch
  - [ ] 30.9 Purge image tombstones and registry rows with dependency checks (D-43)
    - Purge deleted image rows after 30 days (preliminary, verified against the upload window, lease, final pass and 24-hour reconciler filter) only when no open job, file or dependency needs them; add a narrow exception to images_forward_only; purge unused pin_registry rows in the correct foreign-key order; add tests for each blocking dependency
    - _Requirements: 19.16, 19.17, 16.12_
  - [ ] 30.10 Add retention jobs for deletion jobs and storage alerts (D-44)
    - Delete completed storage_deletion_queue rows after 30 days and resolved storage_alerts after 90 days; never delete open jobs or unresolved alerts; add tests
    - _Requirements: 20.13, 19.15_
  - The D-44 periods are reviewed in task 28.1 (GDPR review) before public launch.

## Notes

- Tasks marked with `*` are optional and can be skipped; every security, permission, RLS, quota, image-limit, concurrency and notification test is required.
- S1 (tasks 13 to 15) may run in parallel with step C once the owner approves the Three.js installation; P2/P3 (task 19) needs the S1 decision.
- Task 25 (step G) depends on Z1 and on the owner's choice in task 24. The method and function names stay open until then (PV-11).
- Step L (task 27) is built after the pin system and before public launch.
- Properties 1 to 42 each map to a test sub-task: P1 4.2, P2 4.7, P3 4.3 and 4.8, P4 19.2, P5 and P6 4.9, P7 11.6, P8 6.6, P9 6.8, P10 7.3, P11 6.7, P12 11.6, P13 6.7 and 11.6, P14 to P17 11.6, P18 6.5, P19 18.9, P20 11.6, P21 11.7 and 18.11, P22 11.6, P23 to P25 18.10, P26 27.3, P27 and P28 20.16, P29 20.11, P30 19.3, P31 to P33 25.2 to 25.4, P34 26.3, P35 4.11 and 6.9, P36 to P38 20.13 and 26.9, P39 and P40 20.14, P41 and P42 20.15.
- The 8 concurrency items of the testing strategy sit in tasks 6.7, 11.7, 18.9, 18.11, 20.11 and 20.14.

## Deferred (outside this spec)

- The remaining map controls (compass, zoom buttons, My Location) and the mobile hamburger menu stay in `world-map-foundation` tasks 7 to 12 and are not part of this plan.
- D-32: a separate technical and visual review of how the globe-to-flat transition is implemented belongs to `world-map-foundation`, is future work and changes nothing now.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["2.1"] },
    { "id": 1, "tasks": ["2.2", "2.3", "2.4"] },
    { "id": 2, "tasks": ["2.5", "2.6", "2.7", "2.8"] },
    { "id": 3, "tasks": ["4.1", "4.5", "14.1"] },
    { "id": 4, "tasks": ["4.2", "4.3", "4.4", "4.6", "4.9", "4.10", "14.2", "14.3", "14.4"] },
    { "id": 5, "tasks": ["4.7", "4.8", "4.11", "4.12", "4.13", "14.5"] },
    { "id": 6, "tasks": ["6.1", "6.10", "8.1", "14.6"] },
    { "id": 7, "tasks": ["6.2", "6.3", "7.1"] },
    { "id": 8, "tasks": ["6.4", "6.5", "6.9", "7.2"] },
    { "id": 9, "tasks": ["6.6", "6.7", "6.8", "7.3", "10.1"] },
    { "id": 10, "tasks": ["10.2", "11.1"] },
    { "id": 11, "tasks": ["11.2"] },
    { "id": 12, "tasks": ["11.3", "11.4", "11.5"] },
    { "id": 13, "tasks": ["11.6", "11.7", "11.8", "16.1"] },
    { "id": 14, "tasks": ["16.2"] },
    { "id": 15, "tasks": ["16.3"] },
    { "id": 16, "tasks": ["18.1", "18.5", "19.1"] },
    { "id": 17, "tasks": ["18.2", "18.4", "19.2", "19.3", "19.4"] },
    { "id": 18, "tasks": ["18.3", "18.6", "18.7", "19.5"] },
    { "id": 19, "tasks": ["18.8", "18.9", "18.10", "18.11", "18.12", "19.6", "19.7"] },
    { "id": 20, "tasks": ["20.1", "20.2"] },
    { "id": 21, "tasks": ["20.3", "20.5", "20.6"] },
    { "id": 22, "tasks": ["20.4", "20.7", "20.8", "20.9", "20.10"] },
    { "id": 23, "tasks": ["20.11", "20.12", "20.13", "20.14", "20.15", "20.16"] },
    { "id": 24, "tasks": ["23.1"] },
    { "id": 25, "tasks": ["23.2", "23.3", "23.4"] },
    { "id": 26, "tasks": ["23.5", "23.6"] },
    { "id": 27, "tasks": ["23.7"] },
    { "id": 28, "tasks": ["25.1"] },
    { "id": 29, "tasks": ["25.2", "25.3", "25.4", "25.5"] },
    { "id": 30, "tasks": ["26.1", "26.2"] },
    { "id": 31, "tasks": ["26.3", "26.4", "26.5", "26.6", "26.7", "26.8", "26.9"] },
    { "id": 32, "tasks": ["26.10", "26.11", "27.1"] },
    { "id": 33, "tasks": ["27.2"] },
    { "id": 34, "tasks": ["27.3"] },
    { "id": 35, "tasks": ["28.1"] },
    { "id": 36, "tasks": ["30.1", "30.2"] },
    { "id": 37, "tasks": ["30.3", "30.4"] },
    { "id": 38, "tasks": ["30.5", "30.6"] },
    { "id": 39, "tasks": ["30.7", "30.8"] },
    { "id": 40, "tasks": ["30.9"] },
    { "id": 41, "tasks": ["30.10"] }
  ]
}
```
