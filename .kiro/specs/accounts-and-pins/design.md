# Design Document

## Overview

This document is the technical design for the `accounts-and-pins` spec of Fiskekartan. It covers accounts, profiles and settings, the pin system (normal pins, favourite copies, self-favourites, species, private notes, images, quotas, restricted areas), reports and moderation, administrators, in-app moderation notifications, the storage-alert overview, account deletion, popularity-based map zones, the Pin Creator v1 and 3D pins on the map.

The design reproduces the approved `architecture-baseline.md` (the "Baseline") except where owner decisions D-1 to D-39 and the design-review decisions R1 to R14 change or extend it. The Baseline file stays unchanged as the original approved baseline (D-38); every deviation is recorded in "Baseline Extensions and Changes" below. Items marked "pending verification" (PV-1 to PV-14 in `requirements.md`) are not decided here; their status is tracked in the table "Status of Pending Verification Items".

Key design principles:

- **The database is the security boundary.** All creation, publication, favouriting, image, profile-read and moderation flows are SECURITY DEFINER RPCs that follow the Baseline 5.1 checklist. Row-level security (RLS), column privileges and triggers are separate layers that each reject bypasses.
- **Least privilege for profile data.** Other users and Guests never receive `SELECT` on `profiles`, `user_settings` or `user_pin_designs`, and no view exposes them. Visitable profiles are read through narrow RPCs that accept an exact key and return a fixed column set (D-17).
- **One mechanism for each concern.** One image retirement function (`private.retire_image`), one deletion queue, one shared pin renderer, one pin-design rule set (TypeScript and SQL, tested against shared fixtures).
- **Server-side processing only.** Images are sanitised in an Edge Function; the browser preview is cosmetic.
- **No pins on the globe.** Pins exist only in Flat_Map_Mode. The pin layer is switched off in Globe_Mode and during the projection transition (zoom below `PROJECTION_TRANSITION_END`, currently 7), and no map-zone request is made there (D-28, D-33).
- **Method decisions stay open where the owner has reserved them.** The map-zone selection method is chosen after spike Z1 (D-27); the production 3D approach after spike S1 (D-30).
- **Existing app preserved.** The globe, the globe-to-map transition, the map styles and the MapLibre GL JS architecture of `world-map-foundation` are untouched. New code lives in new modules and attaches to the existing map instance. A separate review of how the globe-to-flat transition is implemented is future work in `world-map-foundation` (D-32) and changes nothing here.

### Research Summary

The design relies on documented behaviour of the Baseline's chosen stack, plus a read-only analysis of the existing map code for PV-10. Points marked "verified in step/spike" are re-checked before dependent work:

- PostgREST exposes only the `public` schema; functions in `private` are not callable through the API. SECURITY DEFINER functions need `SET search_path = ''` to avoid search-path hijacking.
- **PostgreSQL views and RLS.** A view runs with the privileges of the view owner (normally `postgres`, which bypasses RLS) unless it is created with `security_invoker = true` (PostgreSQL 15+). A view such as `select username, design_data from profiles join user_pin_designs` that is granted to `anon` would therefore return every row regardless of the RLS policies on the underlying tables, and PostgREST would let anyone page through all usernames. This design avoids views for profile data altogether (see "Profile Access Mechanism") and adds a meta-test that fails when any `public` view or materialized view is readable by `anon` or `authenticated` without `security_invoker`.
- Supabase Auth with email confirmations enabled does not issue a session before the email is confirmed. This is the primary mechanism for "an unverified account is treated like a Guest" (Requirement 3.6); the RPC guard `private.assert_user()` is a second layer.
- `pg_cron` and `pg_net` can schedule database jobs and call Edge Functions over HTTP. The Baseline uses both for the deletion queue worker.
- Supabase Storage policies are SQL policies on `storage.objects`, so `private.can_read_image(name)` can be called from a policy.
- Whether Supabase Auth can reject an email change made by a direct Auth API call is unknown (PV-9, D-23). Step A verifies it; the candidate checks are listed under "Email Change Verification (PV-9)".
- **Transition completion (PV-10), read-only analysis of the current code.** `MapLibreContainer` creates the map from a style whose `projection.type` is a MapLibre `interpolate` expression over `["zoom"]` from `vertical-perspective` at zoom `PROJECTION_TRANSITION_START` (5) to `mercator` at `PROJECTION_TRANSITION_END` (7) (`scripts/applyProjection.mjs`, constants in `src/config/mapConstants.ts`; the map review round moved the transition from 9 to 11 to 5 to 7, see D-33). The map never calls `setProjection`. The projection is therefore a pure function of the camera zoom, and the transition is complete at `zoom >= PROJECTION_TRANSITION_END`. The existing `mapView` flag is not usable for pins: it flips at `UI_PANEL_THRESHOLD` (now 3, previously 5), where the globe is still a sphere. Other map-review values (detailed labels from zoom 7, map colours blending over 10 to 11, terrain textures from 11) do not affect pin visibility. See "Globe Mode and Pin Visibility" for the detection design.
- No external research beyond the Baseline was required. The species seed sources (Dyntaxa, GBIF) are named in Requirement 12.10; the concrete list and its provenance file are a separate owner-approved deliverable.

### Status of Pending Verification Items

| Item | Status in this design |
|---|---|
| PV-1 HEIC feasibility | Open. After E0, HEIC is decoded in the browser (D-39); pending the owner's real iPhone photos (12 MP tiled HEIC in Safari and Chrome, `irot`/`imir`, Display P3 and 10-bit/HDR to sRGB, Live Photo and burst files, no EXIF/GPS in server output). Not complete until verified. |
| PV-2 `amr` claim format | Open (F-verification, local Supabase version). |
| PV-3 Signed upload URL lifetime | Open (spike E0). |
| PV-4 MapLibre v6 projection data for custom layers | Open (spike S1). |
| PV-5 Guest report IP limit | Resolved by D-22; designed in "Guest Report Tickets". |
| PV-6 `avatar_path` | Resolved by D-24; column removed. |
| PV-7 Notification storage | Designed in "Notifications and Bulk Groups" (owner approved, X1). |
| PV-8 Already-read bulk notification | Resolved by hidden accumulation until finalisation (owner approved, X2). |
| PV-9 Blocking email change | Open (step A); candidate checks only, no solution pre-decided. |
| PV-10 Transition completion detection | Resolved by D-33: `zoom >= PROJECTION_TRANSITION_END` (currently 7). Still to verify in spike S1: fully mercator at zoom 7 with no frame lag; see "Globe Mode and Pin Visibility". |
| PV-11 Map-zone method and function names | Open (spike Z1, then owner decision). `get_map_zones` is a working name. |
| PV-12 Storage alert records | Designed in "Storage Alerts and Admin Overview" (owner approved, X12). |
| PV-14 Server processing at the maximum dimension | Decided by D-40 (2048 px limit kept, 3-minute lease, at most one automatic retry; see "Processing Lease and Retry"). E0 result (D-39): 59 of 61 requests at 2048 x 2048 succeeded with lazy codec loading; the 2 failures (546 `WORKER_LIMIT`) were first requests on fresh workers; 1.1 to 1.8 s per request against a hosted 2 s CPU limit not enforced locally. Still open: the 2048 px limit is not fully production-verified, local times do not prove the hosted CPU limit is met, and cloud CPU and memory verification is postponed until before publishing. |
| PV-13 Remaining verifications | PV-1 to PV-4 stay open. If a result requires a change to architecture or product requirements, it is reported to the owner before any change. |

## Architecture

### Component Diagram

```mermaid
graph TD
    subgraph Browser
        WC[Web_Client React + TypeScript]
        MAP[MapLibre map - existing world-map-foundation]
        FM[Flat map mode controller]
        PL[Pin layer]
        PR[Pin_Renderer - Three.js]
        WC --> MAP
        WC --> PL
        MAP -->|zoom events| FM
        FM -->|enable or disable| PL
        PL --> PR
        PR --> MAP
    end

    subgraph Supabase
        AUTH[Supabase Auth]
        REST[PostgREST / RPC API]
        subgraph Postgres
            PUB[public schema: tables and RPCs, no profile views]
            PRIV[private schema: helpers]
            CRON[pg_cron + pg_net]
        end
        subgraph Storage
            RAW[(uploads-raw private)]
            IMG[(pin-images private)]
        end
        subgraph EdgeFunctions[Edge Functions]
            PU[process-upload]
            DA[delete-account]
            SGR[submit-guest-report]
            SW[storage-worker]
        end
    end

    TURN[Cloudflare Turnstile]

    WC -->|login, signup, reset| AUTH
    WC -->|RPC calls and permitted table reads| REST
    REST --> PUB
    PUB --> PRIV
    WC -->|signed upload URL| RAW
    WC -->|signed read URLs| IMG
    WC -->|image_id| PU
    WC -->|password re-auth then delete| DA
    WC -->|guest report + Turnstile token| SGR
    SGR -->|server-side verify| TURN
    SGR -->|service_role: issue ticket| REST
    SGR -->|ticket + submit_report| REST
    PU -->|service_role: claim, activate, fail| PUB
    PU --> RAW
    PU --> IMG
    DA -->|service_role| PRIV
    DA -->|auth.admin.deleteUser| AUTH
    CRON -->|http POST| SW
    SW -->|service_role: claim jobs, raise alerts| PUB
    SW --> RAW
    SW --> IMG
    CRON --> PRIV
```

### Schema and Trust Layout

| Layer | Contents | Who can call |
|---|---|---|
| `public` tables | Tables with RLS. `profiles`, `user_settings`, `user_pin_designs` are readable only by their owner | `anon` / `authenticated` per matrix |
| `public` views | None for profile data. Any future view must use `security_invoker = true` | Meta-test enforces |
| `public` RPCs | Exposed functions (catalogue below) | Per explicit allow-list |
| `private` schema | `retire_image`, `assert_admin`, `assert_user`, `can_read_image`, `can_read_pin`, `prepare_account_deletion`, `reconcile_storage`, `notify`, `raise_storage_alert`, `purge_*` cron helpers | Never exposed; called from RPCs and cron |
| Edge Functions | `process-upload`, `delete-account`, `submit-guest-report`, `storage-worker` | Hold the service role key, never exposed to the Web_Client |

Environment (Requirement 1): Supabase CLI and Docker Desktop run PostgreSQL, Auth, Storage and Edge Functions locally. A single folder `supabase/migrations/` is used for the local stack and for any later cloud project (D-1, Requirement 1.6). Secrets (service role key, Turnstile secret, `REPORT_IP_SALT`) live only in Edge Function secrets or a git-ignored `.env`; `.env.example` lists names only (Requirements 1.4, 1.5). No paid service and no Storage image transformation is used (Requirement 1.3). Docker Desktop is used under the free licence for a personal project and re-evaluated if usage changes; this design does not approve any installation (Requirements 1.7, 1.8).

### Function Security Checklist (applies to every RPC)

Every exposed function follows Baseline 5.1 and Requirement 2:

1. `v_uid := auth.uid()`; raise if null (except the anon allow-list functions). No parameter identifies the acting user.
2. Explicit ownership/permission checks (SECURITY DEFINER bypasses RLS).
3. `SECURITY DEFINER SET search_path = ''` and fully qualified names.
4. Internal helpers in `private`.
5. `REVOKE EXECUTE ... FROM PUBLIC, anon, authenticated`; default privileges revoked; explicit `GRANT` allow-list.
6. Admin functions call `private.assert_admin()` (row in `admin_users` and `auth.jwt()->>'aal' = 'aal2'`).
7. Stable error codes only (see Error Handling).

```sql
create function public.set_pin_visibility(p_pin_id uuid, p_visibility text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  perform private.assert_user();
  -- ownership check, lock pin FOR UPDATE, quota for private->public, update
end $$;
revoke execute on function public.set_pin_visibility(uuid, text) from public, anon, authenticated;
grant  execute on function public.set_pin_visibility(uuid, text) to authenticated;
```

### Profile Access Mechanism (D-17, Requirements 4.7 to 4.10, 8.9 to 8.12)

**Problem.** Other users must be able to read the username and personal Pin_Design of a Visitable_Profile (also when the user has no public pin) and the design of every owner of a visible public pin, without any way to list accounts, and without exposing email, private pins, copies, notes or settings.

**Options considered.**

| Option | Result |
|---|---|
| View `public_profiles` granted to `anon` | Rejected. The view runs with owner privileges and bypasses RLS, so `select * from public_profiles` lists every username and design. With `security_invoker = true` the view would need a `SELECT` policy on `profiles` for everyone, which again allows listing. |
| Broad RLS `SELECT` policy on `profiles` and `user_pin_designs` | Rejected. Same enumeration problem; column privileges cannot hide rows. |
| Return the owner design inside map-zone results | Rejected as the primary mechanism. The zone method is not fixed (PV-11); coupling designs to it would couple two open decisions. |
| **Narrow RPCs keyed by exact username or by pin ids (chosen)** | `anon` and `authenticated` have no table privileges on the three tables. Each RPC accepts an exact key, returns a fixed column set and has an explicit upper bound. No RPC accepts a pattern, prefix or paging over accounts. |

**Chosen RPCs** (all `SECURITY DEFINER`, `search_path = ''`, executable by `anon` and `authenticated`):

| Function | Input | Returns | Notes |
|---|---|---|---|
| `get_public_profile(p_username text)` | exact username, compared with `lower()` | `username`, `design_data` | One row or no row. Only for an account with a confirmed email (`auth.users.email_confirmed_at is not null`) and `deletion_requested_at is null`. Works for users without public pins. No pattern matching. |
| `get_profile_favorite_total(p_username text)` | exact username | `favorite_total int` | Sum of `pin_registry.favorite_count` over the user's public normal pins (current value). Same visibility rule. |
| `list_profile_pins(p_username text, p_after_pin_id uuid, p_limit int)` | exact username, keyset paging | public normal pins of that user: `pin_id`, `name`, `latitude`, `longitude`, `created_at`, `popularity` | `p_limit` at most 50. Public normal pins only. |
| `get_pin_owner_info(p_pin_ids uuid[])` | at most 50 pin ids | per pin: `pin_id`, `owner_username`, `design_data`, `is_own` | For public normal pins: the owner's username and current design. For favourite copies owned by the caller: the stored snapshot and a null username. Pins the caller may not read are omitted without any error. Keyed by pin id (not owner id) so a caller cannot probe arbitrary user ids. |

`pins` keeps `SELECT` for public normal pins (Baseline 5.2) but the column grant for `anon` and `authenticated` excludes `owner_id` and `pin_design_snapshot`; the Web_Client learns the owner username and design only through `get_pin_owner_info`. The profile link on a public pin (Requirement 4.8) uses `owner_username` from that RPC.

**Why this avoids the view/RLS problem.** There is no view over `profiles` or `user_pin_designs`. The RPCs are the only path, and each one filters by an exact key inside the function body, so the function cannot return a row the key does not select. Direct reads of the three tables as `anon` or another user fail with a privilege error (no table `GRANT`), and RLS on the owner-only tables is a second layer.

**Residual risk.** A profile is reachable by direct link, so a caller can test whether a guessed username exists. This confirms information that is already public wherever the user has a public pin, does not list accounts, and returns only username and design. No special rate limit applies to individual profile lookups in v1, and this residual risk is accepted because usernames are public (D-34, Requirement 4.12).

**Tests (pgTAP and meta-tests, Requirement 29.18, 29.19).** (a) As `anon` and as another user, `select` from `profiles`, `user_settings`, `user_pin_designs`, `pin_registry`, `pin_private_notes` fails or returns zero rows. (b) For a user without public pins, `get_public_profile` returns exactly the columns `username` and `design_data`; the result contains no email, no settings, no private pin, no copy, no note. (c) `get_pin_owner_info` returns nothing for private pins, for copies of other users, and for more than 50 ids raises an error. (d) No function in the anon or authenticated allow-list returns more than one profile for any single call except `list_profile_pins`/`get_pin_owner_info`, which return pins and owners of requested public pins only; a catalogue meta-test asserts that no allow-listed function accepts a pattern, prefix, offset over accounts or no key. (e) No `public` view or materialized view is selectable by `anon`/`authenticated` unless `security_invoker` is set, and none selects from `profiles`, `user_settings`, `user_pin_designs` or `auth.users`.

## Components and Interfaces

### RPC Catalogue

Caller roles: `anon` (A), `authenticated` (U), `authenticated` + admin + MFA (ADM), `service_role` (SR). Error codes are Stable_Error_Codes unless marked "extension".

| Function | Caller | Purpose and behaviour | Errors | Requirements |
|---|---|---|---|---|
| `search_species(p_query text, p_lang text default null)` | A, U | Case-insensitive, diacritic-sensitive substring search (å, ä, ö are distinct letters; folding is `lower(normalize(x, NFC))`) on `name_en`, `name_sv`, `scientific_name` and the alias text (owner decision, task 26.5); prefix matches first; approved species only, limit 10; also returns `matched_lang` and `matched_name` so the client shows the matched name (an established name or the alias text) as headline | none | 12.2, 12.3, 12.4, 12.8 |
| `get_map_zones(...)` (working name, PV-11) | A, U | Map representatives; signature and exact role depend on the method chosen after Z1, see "Map Zones" | none | 26.x |
| `get_public_profile`, `get_profile_favorite_total`, `list_profile_pins`, `get_pin_owner_info` | A, U | See "Profile Access Mechanism" | none | 4.1, 4.7 to 4.10, 8.9 to 8.12 |
| `submit_report(p_pin_id, p_image_id, p_reason, p_description, p_contact_email, p_ticket uuid default null)` | A, U | Insert report with status `open`; returns receipt `(report_id, received_at)`. For a Guest: only reasons `illegal`/`privacy`, contact email required, and the ticket is consumed atomically in the same transaction | `invalid_ticket` (extension X11) | 23.x, 2.2, 2.10 |
| `change_username(p_username text)` | U | 30-day rule, validation, sets `username_changed_at` | `username_taken`, `username_change_too_soon`, `invalid_username` (extension X11) | 4.4 to 4.6, 3.2, 3.3 |
| `create_pin(p_name, p_latitude, p_longitude, p_permit_required, p_permit_info, p_description, p_visibility default null, p_species int[] default '{}', p_note default null)` returns uuid | U | Per-user lock, quota, restricted-area trigger, insert registry + pin + species + note + activity log | `quota_exceeded`, `restricted_area` | 9.1 to 9.5, 9.11, 10.1, 13.x |
| `set_pin_species(p_pin_id uuid, p_species int[])` | U | Owner only; at most 15; contiguous `sort_order` 0..n-1 | `not_owner` | 12.5 |
| `set_pin_visibility(p_pin_id, p_visibility)` | U | Owner of a normal pin; private to public consumes publish quota; trigger enforces restricted areas; rejects favourite copies | `not_owner`, `quota_exceeded`, `restricted_area` | 10.1, 10.4, 13.1, 14.7 |
| `delete_own_pin(p_pin_id uuid, p_delete_images_everywhere boolean default false)` | U | Locks pin `FOR UPDATE`; retires references (ordinary) or total removal of own images if the flag is set; deletes pin; registry `deleted_at`; counters via trigger; creates no notification. Also used to remove a favourite copy | `not_owner` | 9.8, 9.10, 14.10, 16.1, 16.6, 18.6 | (superseded by D-41: opt-in parameter and keep-images semantics are dropped)
| `favorite_pin(p_original_id uuid)` returns uuid | U | Baseline 6.2 | `own_pin_use_toggle`, `quota_exceeded`, `image_unavailable` | 14.x, 13.3, 13.4 |
| `toggle_own_favorite(p_pin_id uuid)` returns boolean | U | Baseline 6.3 | `not_owner` | 15.x, 2.15 |
| `request_upload(p_pin_id, p_content_type, p_byte_size)` returns `(image_id, object_path)` | U | Baseline 6.4 step 1; reserves the slot, the client then obtains the signed upload URL for `object_path` | `not_owner`, `image_limit_reached` | 17.1 to 17.3, 17.14, 18.x |
| `remove_image_from_pin(p_pin_id, p_image_id)` | U | Ordinary reference removal via `retire_image`; no notification | `not_owner` | 18.4 to 18.6, 19.3 |
| `delete_image_everywhere(p_image_id)` | U | Uploader only; total removal with `blocked_reason='uploader'`; no notification | `not_owner` | 19.5 to 19.7 |
| `list_my_notifications()` | U | Visible notifications of the caller, newest first | none | 30.19 |
| `mark_notification_read(p_notification_id)` | U | `first_read_at = coalesce(first_read_at, now())`, only own visible row | `not_owner` | 30.20 to 30.22 |
| `admin_list_reports(p_status, p_after, p_limit)` | ADM | Reports with minimal target data | permission | 24.11 |
| `admin_dismiss_report(p_report_id, p_reason)` | ADM | Status `dismissed`, log; no notification | permission | 24.5, 30.18 |
| `admin_remove_pin(p_pin_id, p_report_id, p_reason, p_reason_code)` | ADM | Baseline 6.10 plus notifications and pin-name snapshots (see sequence) | permission | 24.6, 24.7, 30.2 to 30.7, 30.28 to 30.32 |
| `admin_remove_image(p_image_id, p_report_id, p_reason, p_reason_code)` | ADM | Total removal `blocked_reason='admin'` (or `privacy_request`), log, notify uploader | permission | 19.8, 19.9, 30.5, 30.6 |
| `admin_list_public_pins_in_zone(p_zone_id, p_after_pin_id, p_limit)` | ADM | Pages of at most 500, GiST index | permission | 25.1 |
| `admin_privatize_pins(p_zone_id, p_pin_ids uuid[], p_reason, p_batch_group_id uuid default null)` returns `(batch_group_id, privatized uuid[], skipped uuid[])` | ADM | Baseline 6.9 plus hidden notification increments | permission, `batch_group_finalized` (extension X11) | 25.2 to 25.8, 30.8 to 30.13 |
| `admin_finalize_bulk_privatization(p_batch_group_id uuid)` | ADM | Makes group notifications visible, closes the group, logs | permission | 30.8, 30.11, 30.13 |
| `admin_list_storage_alerts(p_status text default 'unresolved', p_after bigint default null, p_limit int default 50)` | ADM | Lists Storage_Alerts (see "Storage Alerts and Admin Overview"); `p_status` in `unresolved`, `unreviewed`, `reviewed`, `resolved`; `p_limit` at most 100 | permission | 20.13 to 20.15, 20.17 |
| `admin_mark_storage_alert_reviewed(p_alert_id bigint)` | ADM | Sets `reviewed_at`/`reviewed_by` once; never sets `resolved_at`; deletes no file | permission | 20.15, 20.16 |
| `claim_image_processing(p_image_id)`, `activate_image(p_image_id, p_token)`, `fail_image(p_image_id, p_token)`, `release_image_processing(p_image_id, p_token)` | SR | Baseline 6.4 with a 3-minute lease (D-40); `release_image_processing` is new (X22). Behaviour in "Processing Lease and Retry". `claim_image_processing` returns `claimed`, `processing_in_progress`, `already_active` or a failed result | `processing_in_progress` | 17.7 to 17.9, 17.23 to 17.28, 2.3, 2.9 |
| `claim_deletion_jobs(p_limit)`, `finish_deletion_job(...)`, `refuse_deletion_job(...)`, `raise_storage_alert(...)` | SR | Worker side of Baseline 6.6; `finish_deletion_job` also resolves alerts of that job | none | 20.x |
| `issue_guest_report_ticket(p_ip_hash text)` | SR | Counts tickets of the IP hash and inserts a new ticket under an advisory lock (see "Guest Report Tickets") | `quota_exceeded` | 23.3 to 23.4, 23.12 to 23.15 |

### Edge Functions

| Function | Trigger | Responsibility |
|---|---|---|
| `process-upload(image_id)` | Web_Client after the raw upload finished | Verify JWT and uploader, `claim_image_processing`, magic-byte check, read header dimensions before decoding, reject longest side above 2048 px (`image_too_large`, FK014) and invalid, truncated or corrupt files (`image_invalid`, FK015), decode, EXIF orientation if still present, WebP encode without metadata (no server downscaling, D-39; codecs loaded lazily, WASM bundled and pinned), write only if at least 60 s of the 3-minute lease remain with `upsert:false` to `pin-images/{image_id}/{token}.webp`, `activate_image`; on a permanent error (`image_invalid`, `image_too_large`) `fail_image`; on a transient internal error `release_image_processing`; best-effort deletion of own new file if activation is rejected. See "Processing Lease and Retry" |
| `delete-account` | Web_Client after `signInWithPassword` | Verify JWT, require `amr` entry `method='password'` with timestamp at most 300 s old (format pending verification PV-2), call `private.prepare_account_deletion(uid)`, then `auth.admin.deleteUser(uid)` |
| `submit-guest-report` | Web_Client for Guests | Verify the Turnstile token server-side with the secret, compute `HMAC-SHA256(ip, REPORT_IP_SALT)`, call `issue_guest_report_ticket(ip_hash)`, call `submit_report` with the ticket, return the receipt. Failed verification or ticket problems return `invalid_ticket`; the IP limit returns `quota_exceeded` |
| `storage-worker` | `pg_cron` + `pg_net` every minute | Claim jobs with `SKIP LOCKED`, run the precondition checks, delete objects idempotently, complete or reschedule, raise alerts |

### Scheduled Jobs (pg_cron)

| Job | Schedule | Action | Requirements |
|---|---|---|---|
| `storage-worker-tick` | every minute | `net.http_post` to `storage-worker` | 20.1 to 20.9 |
| `abandoned-uploads` | every 15 min | `pending` images older than 3 h: mark `failed`, remove reservation, enqueue `image_purge` | 17.10 |
| `reconcile-storage` | daily | `private.reconcile_storage()`; also sets `resolved_at` on `unknown_image_object` alerts whose object no longer exists | 20.10, 20.11, 20.13 |
| `purge-activity-log` | daily | delete `pin_activity_log` rows older than 30 days | 13.10 |
| `retry-account-deletion` | hourly | call `delete-account` retry path for `profiles.deletion_requested_at is not null` | 22.7 |
| `purge-guest-report-data` | every 15 min | delete `guest_report_tickets` rows older than 24 hours; daily: null `reports.contact_email` where `resolved_at < now() - interval '30 days'` | 23.11, 23.14 |
| `finalize-stale-bulk-groups` | every 15 min | finalise groups with `last_batch_at < now() - interval '24 hours'` | 30.8 |
| `purge-read-notifications` | daily | delete notifications where `first_read_at < now() - interval '30 days'` | 30.24, 30.25 |

### Frontend Modules

New code only; existing modules (`MapLibreContainer`, `Sidebar`, `MainMenuOverlay`, background, map styles) stay unchanged. The pin layer attaches through the existing `MapContext` (`map` instance) and does not modify `MapLibreContainer`.

| Module (new folder) | Responsibility |
|---|---|
| `src/supabase/` | Typed Supabase client, mocked in component tests (Requirement 29.10) |
| `src/auth/` | Registration (email, password, username), login, verification notice, password reset, re-authentication dialog, no email-change UI (3.9; hiding is not the protection, see PV-9) |
| `src/pins/layer/` | `flatMapMode.ts` (transition detection), pin layer controller, requests representatives, feeds the Pin_Renderer, popups |
| `src/pins/forms/` | Create/edit form, map-click and explicit-GPS placement (no background tracking), visibility, permit fields, restricted-area error, publication notice component |
| `src/pins/species/` | Autocomplete over `search_species`, maximum 15 chips |
| `src/pins/gallery/` | Client-side decode, orientation and downscaling to at most 2048 px (HEIC natively in Safari, otherwise a lazily loaded WASM decoder; the full-size original is never uploaded), Slots 0 to 6, local preview of pending uploads, "processing" slots, remove reference, "Delete image everywhere" confirmation, batch signed URLs (10 min) |
| `src/pins/favorites/` | Favourite/unfavourite, confirmation on removal, "My favourites" list (copies + self-favourites) |
| `src/profile/` | Public profile through `get_public_profile`, `get_profile_favorite_total`, `list_profile_pins`; username change; settings (default visibility, map style, background theme) |
| `src/pin-design/` | Types, `validatePinDesign`, `palettes/v1.ts`, `defaults.ts`, `computePinLayout`, shared fixtures `fixtures/*.json` |
| `src/pin-renderer/` | Shared Pin_Renderer (interface below), padlock and flame overlays |
| `src/pin-creator/` | Editor UI with rotatable preview, shape/colour/size/rotation/order controls, save |
| `src/notifications/` | Bell with unread count, list, mark as read; text built from `kind`, `reason_code`, `pin_count`, `pin_name_snapshot`; the name is rendered only as a React text node |
| `src/admin/` | Minimal admin screens (reports, removal, bulk privatisation) and the storage-alert list, all behind MFA login |

### Publication Form Notice (D-20, Requirement 10.12)

The form for creating a public pin and for changing a pin to public shows this exact text, held in one constant `PUBLICATION_NOTICE` and covered by a component test that compares the rendered text with the string:

> Always check local fishing regulations and restrictions before publishing a fishing spot. The absence of a marked restricted area does not guarantee that fishing or publishing is permitted.

### Pin_Renderer Interface

The production 3D approach is chosen after spike S1 (A: MapLibre custom layer with Three.js in the shared WebGL context; B: separate Three.js canvas overlay positioned with `map.project()`). Real 3D pins are the first choice; pre-rendered icons are not a permanent replacement without owner approval (D-30). Three.js is installed only when the relevant implementation step is explicitly started with the owner's permission (Requirement 27.14). The renderer contract is the same for both approaches (Requirement 27.5):

```ts
interface RenderPin {
  id: string;
  lng: number; lat: number;
  design: PinDesign;          // validated, schemaVersion 1
  isPrivate: boolean;         // padlock
  popularity: number;         // flame level derived by flameLevel()
}
interface PinRendererHost {   // implemented by adapter A or B
  attach(map: maplibregl.Map): void;
  detach(): void;
}
interface PinRenderer extends PinRendererHost {
  setPins(pins: RenderPin[]): void;  // at most 20 on the map
  setEnabled(enabled: boolean): void; // false: draw nothing, release per-frame work (Globe_Mode)
  invalidate(): void;                // request one redraw
  renderPreview(canvas: HTMLCanvasElement, design: PinDesign): Disposable; // editor + profile
  dispose(): void;
}
```

Shared pure modules independent of the adapter: `computePinLayout(design)` (bounding boxes after rotation, bottom-up stacking with `gapAbove`, centre on the Y axis), `flameLevel(popularity)` (0 to 4 none, 5 to 24 small orange, 25 to 99 stronger orange, 100+ blue), the geometry cache (at most 9 shared geometries) and the material cache (at most 48 materials). Map tilt stays disabled for users. While enabled (Flat_Map_Mode only), redraw happens on `move`, `zoom`, `rotate`, frames of an active map animation and `setPins`, with no continuous loop while the scene is unchanged (Requirements 27.2, 27.11, 27.12). The padlock and flames use the same renderer (27.13, 8.7, 8.8). Because pins are never shown in Globe_Mode, the adapters need no back-of-globe culling (Requirement 27.7).

### Globe Mode and Pin Visibility (D-28, D-33, PV-10, Requirements 26.17, 27.6 to 27.10, 27.15)

**Rule.** No pin is drawn and no map-zone request is made in Globe_Mode (zoom below `PROJECTION_TRANSITION_START`, currently 5) or during the projection transition (zoom 5 to 7). Pins may be shown from zoom 7, when the map is fully flat (`zoom >= PROJECTION_TRANSITION_END`), and are hidden again when the user zooms back below 7 (D-33).

**How the Web_Client detects "transition completed" using the existing implementation (no change to it).**

1. The projection is declared in the style (`projection.type` = `interpolate` over `["zoom"]`, `vertical-perspective` at 5, `mercator` at 7) and is never changed at runtime. It is a pure function of `map.getZoom()`.
2. Therefore Flat_Map_Mode is exactly `zoom >= PROJECTION_TRANSITION_END`. A new module `src/pins/layer/flatMapMode.ts` imports `PROJECTION_TRANSITION_END` from `src/config/mapConstants.ts` (single source of truth; the value is not duplicated) and exports `isFlatMapMode(zoom: number): boolean` and a hook `useFlatMapMode(map)`.
3. The hook follows the existing pattern of `MapLibreContainer` (`map.on('zoom', ...)`, initial evaluation on `load`, cleanup with `map.off`). It reads `map.getZoom()` on every `zoom` event, so jumps (`jumpTo`, continent shortcuts, `flyTo`) and wheel zoom are all covered, and the result flips synchronously on the same event that changes the camera.
4. The existing `mapView` flag (`zoom >= UI_PANEL_THRESHOLD` = 3) is not used, because between zoom 3 and 7 the map is still a globe or a blend.

**Hide and show behaviour.**

```mermaid
stateDiagram-v2
    [*] --> Hidden
    Hidden --> Hidden : zoom below 7, no pins and no zone requests
    Hidden --> Visible : zoom reaches 7 and cached or fetched data for the view is ready
    Visible --> Hidden : zoom event with zoom below 7 hides pins and aborts requests
    Visible --> Visible : move or zoom within flat map, redraw on demand
```

- Entering Hidden is immediate on the `zoom` event: the controller calls `renderer.setEnabled(false)`, clears the pin set, aborts in-flight zone requests (AbortController) and bumps a generation counter so a late response is discarded.
- Entering Visible only enables drawing when `zoom >= PROJECTION_TRANSITION_END` (7) and a representative set for the current view exists; data for the view is requested after `moveend` (debounced) while Flat_Map_Mode holds. A response that arrives after the mode changed is dropped through the generation counter. This avoids the "appear then vanish" pattern when the user oscillates around zoom 7.
- Because the condition is a threshold on one number read from the same event that moves the camera, there is no intermediate state where pins and projection disagree except possibly one frame of render lag; spike S1 measures this (see S1 scenarios).

**What must still be verified (cannot be concluded from reading the code).**
- That the rendered projection reaches mercator exactly at zoom 7 under MapLibre 6.18.0 (no easing offset between the `zoom` event and the frame in which the shader finishes the blend). Test: spike S1, compare the `zoom` event timing with rendered frames around 6.9 to 7.1.
- Whether MapLibre 6.x exposes a projection-transition value to custom layers (for approach A, in the `render` arguments) that can serve as a second, exact signal. Verified in S1 together with PV-4; if it exists it may refine, but not replace, the zoom threshold.
- That `buildMapStyle` and `applyMapTheme` preserve the `projection` field for both map styles (not expected to change it, as neither references projection). Verified by a unit test in the pin-layer step that loads both themes and asserts the projection expression.
- Owner confirmation that pins appear from zoom 7 is given (D-33, review item N2 decided).

## Data Models

Conventions: `text` + `CHECK` instead of enums, UUID primary keys unless noted, PostGIS `geography`, `timestamptz` (Requirement 2.20). Tables marked "(Baseline 4.x)" are reproduced from the Baseline; others are extensions listed under "Baseline Extensions and Changes".

### Identity and Pins (Baseline 4.1)

```sql
create table public.pin_registry (
  pin_id uuid primary key,
  pin_kind text not null check (pin_kind in ('normal','favorite')),
  owner_id uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz, admin_removed_at timestamptz,
  favorite_count int not null default 0 check (favorite_count >= 0)
);
create table public.pins (
  pin_id uuid primary key references public.pin_registry,
  owner_id uuid not null references auth.users on delete cascade,
  pin_type text not null check (pin_type in ('normal','favorite')),
  original_pin_id uuid references public.pin_registry,
  visibility text not null default 'private' check (visibility in ('private','public')),
  is_favorite boolean not null default false,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  location geography(Point,4326) generated always as
    (st_setsrid(st_makepoint(longitude, latitude),4326)::geography) stored,
  permit_required text not null check (permit_required in ('yes','no','unknown')),
  permit_info text check (char_length(permit_info) <= 500),
  description text check (char_length(description) <= 2000),
  pin_design_snapshot jsonb,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check ((pin_type='normal' and original_pin_id is null and pin_design_snapshot is null)
      or (pin_type='favorite' and original_pin_id is not null
          and pin_design_snapshot is not null and visibility='private')),
  check (pin_type='normal' or is_favorite=false)
);
create unique index pins_one_copy_per_original on public.pins (owner_id, original_pin_id)
  where pin_type='favorite';
create index pins_location_gist on public.pins using gist (location);
create table public.pin_private_notes (
  pin_id uuid primary key references public.pins on delete cascade,
  note text not null check (char_length(note) <= 5000), updated_at timestamptz not null default now()
);
```

An empty note is allowed (D-3). Triggers: `pins_registry_sync`, `pins_favorite_count`, `pins_protect_columns` (second layer for protected columns, Requirement 2.14), `pins_restricted_zone` (Baseline 5.3), `pins_updated_at`. Column privileges for `authenticated`: `SELECT` on all columns except `owner_id` and `pin_design_snapshot` (these are served only through `get_pin_owner_info`), and `UPDATE (name, latitude, longitude, permit_required, permit_info, description)` only; no `INSERT`/`DELETE`. `anon` has the same column `SELECT` limited by the RLS policy to public normal pins.

### Species (Baseline 4.2)

`species(species_id integer identity PK, slug unique, scientific_name unique, name_sv, name_en, status check in ('draft','approved'))`, `species_aliases(species_id → species on delete cascade, lang check '^[a-z]{2}$', alias, alias_norm generated lower(unaccent(alias)), PK(species_id, lang, alias))` with index `(alias_norm text_pattern_ops)` for prefix search, `pin_species(pin_id → pins on delete cascade, species_id → species, sort_order smallint check 0..14, PK(pin_id, species_id), UNIQUE(pin_id, sort_order) deferrable initially deferred)`. The unique `sort_order` 0 to 14 limits a pin to 15 species. Official names are also stored as aliases by the seed migration (Requirement 12.4). The schema has no country field, so the register is not tied to Sweden and supports more than 100 species (Requirements 12.13, 12.14).

**Species seed (D-8, D-26).** The seed migration inserts the owner-approved list of 20 to 30 common Swedish freshwater and coastal species. Scientific names are verified against Dyntaxa and/or GBIF before import. Provenance, sources and licence terms are documented in a separate version-controlled file next to the migration (`supabase/migrations/<timestamp>_species_seed.sources.md`), and the database gets no provenance or licence columns. The list is presented to the owner for approval before the import.

### Images (Baseline 4.3)

Reproduced as in the Baseline: `images` with `status` lifecycle (`pending`, `active`, `unreferenced`, `failed`, `blocked`, `deleted`), `blocked_reason`, `processing_token`, `processing_lease_until`, `upload_window_ends_at`, constraints `status <> 'active' or storage_path is not null` and `status <> 'blocked' or (blocked_reason is not null and blocked_at is not null)`; trigger `images_forward_only` enforces `pending → active|failed|blocked`, `active → unreferenced|blocked`, `failed|unreferenced|blocked → deleted`. `pin_images(pin_id, image_id, sort_order 0..6, slot_state in ('reserved','active'), PK(pin_id,image_id), UNIQUE(pin_id, sort_order) deferrable initially deferred)` with trigger `pin_images_rules` (reserved only for a `pending` image uploaded to that pin by the owner in the same transaction; active only for an `active` image; transition only `reserved → active` by `activate_image`). `storage_deletion_queue` as in the Baseline, including both partial unique indexes on open jobs and the check tying `object_path` to `artifact_cleanup`.

The unique index on `(pin_id, sort_order)` together with the check `sort_order between 0 and 6` bounds a pin to seven slots under concurrency (Requirements 18.1, 18.2). Image paths: raw `uploads-raw/{uploader_id}/{image_id}`; processed `pin-images/{image_id}/{processing_token}.webp`.

### Accounts, Settings, Designs (Baseline 4.4 with changes)

```sql
create table public.profiles (
  user_id uuid primary key references auth.users on delete cascade,
  username text not null check (username ~ '^[A-Za-z0-9_]{3,20}$'),
  created_at timestamptz not null default now(),
  username_changed_at timestamptz, deletion_requested_at timestamptz
  -- avatar_path removed (D-9, D-24, Requirement 4.11)
);
create unique index profiles_username_ci on public.profiles (lower(username));
create table public.user_settings (
  user_id uuid primary key references auth.users on delete cascade,
  default_pin_visibility text not null default 'private' check (default_pin_visibility in ('private','public')),
  map_style text not null default 'original' check (map_style in ('original','classic')),
  background_theme text not null default 'lake' check (background_theme in ('lake','deep_sea'))
);
create table public.user_pin_designs (
  user_id uuid primary key references auth.users on delete cascade,
  design_data jsonb not null check (public.is_valid_pin_design(design_data)),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.pin_design_defaults (
  default_version int primary key,
  design_data jsonb not null check (public.is_valid_pin_design(design_data)),
  is_active boolean not null default false
);
create unique index pin_design_defaults_one_active on public.pin_design_defaults (is_active) where is_active;
```

RLS: each of `profiles`, `user_settings`, `user_pin_designs` has one `SELECT` policy `user_id = auth.uid()` for `authenticated` (and `UPDATE` on own rows where permitted). `anon` and other users have no table privileges on them. Other users read profile data only through the RPCs in "Profile Access Mechanism".

The sign-up trigger on `auth.users` (`private.handle_new_user`, SECURITY DEFINER) reads the username from `raw_user_meta_data`, inserts `profiles` and `user_settings`, and copies the active default into `user_pin_designs` in the same transaction (Requirements 3.5, 8.1). A failed insert (invalid or duplicate username) aborts the registration (3.2, 3.3). The case-insensitive unique index reserves the username at account creation (3.4).

Background themes are exactly `lake` (default) and `deep_sea` (D-7); both are drawn dark and subdued and are separate from the map styles. Their visuals are frontend work in step H.

`is_valid_pin_design(jsonb)` is an `IMMUTABLE` SQL function. It checks: top-level keys exactly `schemaVersion`=1, `paletteVersion`=1, `shapes`; 1 to 3 shapes; each shape has exactly the keys `shape,color,size,rotX,rotY,gapAbove`; `shape` in the nine names; `color` integer 0 to 47; `size` in S/M/L; `rotX` and `rotY` integers divisible by 15 in 0 to 345; `gapAbove` in 0, 1, 2. Unknown keys, `rotZ` and position fields are rejected because the key set must match exactly (Requirements 6.1 to 6.5).

### Quotas, Restricted Areas, Moderation, Admins (Baseline 4.5)

Reproduced as in the Baseline: `pin_activity_log`, `restricted_zones` (`source_url text not null check (btrim(source_url) <> '')`; the table may stay empty, D-6), `reports`, `moderation_actions`, `moderation_action_items`, `admin_users`. `reports` keeps `reporter_id` on delete set null and the three CHECK constraints for guests. `moderation_actions.action_type` keeps the four Baseline types; notifications link through `logical_action_id` and are not an action type. `moderation_actions` and `moderation_action_items` have `BEFORE UPDATE OR DELETE` triggers that raise, in addition to no grants (Requirements 2.18, 24.10). `moderation_action_items` has no foreign key on `pin_id`, as in the Baseline.

Restricted areas: v1 includes the mechanism; zones are loaded only by administrator-run migrations and only from verified, documented sources; no boundary is constructed or assumed. Documentation states that the absence of a registered area does not mean fishing or publication is legally permitted (Requirements 10.6 to 10.9).

### Notifications and Bulk Groups (X1, X2; PV-7, PV-8; D-11 to D-16, D-18)

```sql
create table public.moderation_batch_groups (
  batch_group_id uuid primary key,
  admin_id uuid references auth.users on delete set null,
  zone_id uuid not null references public.restricted_zones,
  created_at timestamptz not null default now(),
  last_batch_at timestamptz not null default now(),
  finalized_at timestamptz
);
create table public.user_notifications (
  notification_id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references auth.users on delete cascade,
  logical_action_id uuid not null,
  kind text not null check (kind in ('pin_removed','favorite_copy_removed','image_removed','pins_privatized')),
  reason_code text not null check (reason_code in
    ('serious_violation','disallowed_image','privacy_request','restricted_area')),
  pin_count int check (pin_count > 0),
  pin_name_snapshot text check (char_length(pin_name_snapshot) <= 80),
  created_at timestamptz not null default now(),
  visible_at timestamptz,
  first_read_at timestamptz,
  unique (recipient_id, logical_action_id),
  check ((kind = 'pins_privatized') = (pin_count is not null)),
  check (pin_name_snapshot is null or kind in ('pin_removed','favorite_copy_removed')),
  check (first_read_at is null or visible_at is not null)
);
create index user_notifications_recipient on public.user_notifications (recipient_id, created_at desc);
create index user_notifications_retention on public.user_notifications (first_read_at) where first_read_at is not null;
```

Design decisions:

- **Fixed vocabulary plus one name snapshot.** The table stores `kind`, `reason_code`, `pin_count` and the optional `pin_name_snapshot`. The administrator's free-text reason stays in `moderation_actions.reason`. The Web_Client builds localised text from these fields (Requirement 30.15, 30.16). Reporter identity, contact details and other users' data never enter the table.
- **Pin-name snapshot (D-18, owner decision on R2).** The snapshot is allowed only for `pin_removed` and `favorite_copy_removed` (CHECK) and is at most 80 characters, like pin names. `admin_remove_pin` captures it before any deletion. For the owner of the original it is the name of the original pin; for the owner of a favourite copy it is the name of that owner's own copy, so no notification carries a name of a pin owned by another user (Requirement 30.29). If no name is available (for example the original was voluntarily deleted earlier and only the registry row remains), the column is null and the client shows generic text (Requirement 30.32). `pins_privatized` and `image_removed` never carry a name (Requirement 30.33). The snapshot is readable only by the recipient (same RLS policy as the row), follows the same retention and account-deletion rules as the row (Requirement 30.34), and is rendered only as a React text node, never through `dangerouslySetInnerHTML` (Requirement 30.30). A lint rule forbids `dangerouslySetInnerHTML` in `src/notifications/`, and a component test renders a name containing `<img src=x onerror=alert(1)>` and asserts that it appears as literal text.
- **`logical_action_id`** is `moderation_actions.action_id` for single-transaction actions and the `batch_group_id` for bulk privatisation (Requirements 30.10, 30.11). `UNIQUE (recipient_id, logical_action_id)` enforces "at most one per recipient per Logical_Admin_Action" in the database and makes pin-removal priority work with `ON CONFLICT DO NOTHING` (Requirement 30.7).
- **Hidden accumulation for bulk actions (PV-8).** A bulk batch upserts rows with `visible_at = NULL` and adds its per-owner count (`pin_count = pin_count + n`) inside the batch transaction (Requirement 30.13). The rows become visible only when `admin_finalize_bulk_privatization` or the stale-group job runs. A recipient never sees a partial count and never holds an already-read notification that later changes, so D-15 and D-16 need no change. A rolled-back batch rolls back its increments, so the stated count equals committed privatisations.
- **Batch group table.** `moderation_batch_groups` lets the database bind a group to one admin and one zone, reject batches after finalisation (`batch_group_finalized`) and find stale groups. The one-`moderation_actions`-row-per-batch rule and the shared `batch_group_id` stay unchanged (Requirement 30.10).
- **Auto-finalisation after 24 hours without a new batch.** Otherwise owners would not be told about privatisations that really happened. The value is accepted by the owner (R3).
- **Retention (D-16).** Unread rows stay until read. `first_read_at` is set once via `coalesce`. The daily job deletes rows with `first_read_at < now() - interval '30 days'`. Deleting notifications never touches `moderation_actions` (no foreign key from notifications to the log; only the shared id value).

`private.notify(p_recipient uuid, p_logical_action uuid, p_kind text, p_reason_code text, p_pin_count int, p_pin_name text, p_visible boolean)` is the only writer. It truncates the name to 80 characters, stores null for an empty name, and performs `INSERT ... ON CONFLICT (recipient_id, logical_action_id) DO NOTHING` for single actions and `ON CONFLICT ... DO UPDATE SET pin_count = user_notifications.pin_count + EXCLUDED.pin_count` for bulk rows (kind `pins_privatized`, `visible_at` null). `user_notifications` has RLS enabled, a select policy `recipient_id = auth.uid() and visible_at is not null`, and no INSERT/UPDATE/DELETE grants (Requirements 2.19, 30.1, 30.22).

### Guest Report Tickets (X5; D-22, D-10; resolves PV-5)

```sql
create table public.guest_report_tickets (
  ticket_id uuid primary key default gen_random_uuid(),
  ip_hash text not null,                 -- HMAC-SHA256(ip, REPORT_IP_SALT), never the raw IP
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '10 minutes',
  used_at timestamptz
);
create index guest_report_tickets_ip on public.guest_report_tickets (ip_hash, created_at);
```

RLS enabled, no grants for `anon` and `authenticated`; only `service_role` inserts.

- **Turnstile server-side.** `submit-guest-report` verifies the Turnstile token with the Cloudflare siteverify endpoint using the secret held only in the Edge Function. Without a successful verification no ticket is issued and the function returns `invalid_ticket`.
- **Rate limit.** `issue_guest_report_ticket(p_ip_hash)` runs under `pg_advisory_xact_lock(hashtext(p_ip_hash))`, counts tickets of the hash created in the last 60 minutes (limit 5) and in the last 24 hours (limit 20), and inserts a new ticket only below both limits; otherwise it raises `quota_exceeded`. The lock makes the limit exact under concurrent requests. Logged-in users never call this path, so IP limits do not apply to them (Requirement 23.15).
- **Single use and expiry.** `submit_report`, when `auth.uid()` is null, runs `update guest_report_tickets set used_at = now() where ticket_id = $1 and used_at is null and expires_at > now() returning 1` in the same transaction as the report insert. Zero rows (missing, used or expired) raises `invalid_ticket`. A reused ticket therefore always fails, and a rolled-back report leaves the ticket unused. Expiry is 10 minutes and each ticket is single-use (D-35).
- **Data minimisation.** IPs are stored only as salted HMAC hashes, never in plain form. A job deletes ticket rows 24 hours after creation, which also bounds the rolling count window (Requirements 23.13, 23.14).
- **Error codes.** Missing, used or expired ticket and failed Turnstile verification: `invalid_ticket`. Exceeded IP limit: `quota_exceeded`. No new code is added for this flow, which resolves the open question about rejected guest reports in `requirements.md`.
- **Receipt.** `submit_report` returns `(report_id, received_at)`; the Web_Client shows an immediate confirmation to users and Guests and nothing further after the case closes (Requirements 23.9, 23.10).

### Storage Alerts and Admin Overview (X12; D-19; PV-12)

```sql
create table public.storage_alerts (
  alert_id bigint generated always as identity primary key,
  alert_type text not null check (alert_type in
    ('job_max_attempts','job_precondition_refused','unknown_image_object','late_write_refused','processing_failed')),
  created_at timestamptz not null default now(),
  image_id uuid references public.images on delete set null,
  job_id bigint references public.storage_deletion_queue on delete set null,
  detail text check (char_length(detail) <= 500),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users on delete set null,
  resolved_at timestamptz,
  check (reviewed_by is null or reviewed_at is not null)
);
create index storage_alerts_open on public.storage_alerts (created_at desc) where resolved_at is null;
```

RLS enabled, no grants to `anon` or `authenticated`.

- **Writers.** Only `private.raise_storage_alert(type, image_id, job_id, detail)` inserts rows (called by the worker RPCs, the reconciler and `fail_image`). It sanitises `detail`: truncates to 500 characters and replaces JWT-like and long token-like strings with `[redacted]`. Messages never contain secrets, keys or signed URLs; paths appear only as image ids.
- **Statuses.** Derived, not stored: `unreviewed` (`reviewed_at` null, `resolved_at` null), `reviewed` (`reviewed_at` set, `resolved_at` null), `resolved` (`resolved_at` set).
- **`resolved_at` is set only by the system.** `finish_deletion_job` sets it for alerts of that `job_id` when the job later completes; `reconcile_storage` sets it for `unknown_image_object` alerts whose object no longer exists and for alerts whose condition it no longer finds. `admin_mark_storage_alert_reviewed` sets only `reviewed_at` and `reviewed_by`, deletes no file and never touches `resolved_at` (Requirement 20.16). Calling it twice leaves the first review time unchanged.
- **Access.** `admin_list_storage_alerts` and `admin_mark_storage_alert_reviewed` call `private.assert_admin()` (admin row and `aal2`), so `anon`, users and admins without an MFA session are rejected (Requirement 20.15). The list is keyset-paged and refreshed only when the Admin presses a refresh button; there is no polling, email, push or real-time channel (Requirements 20.17, 20.18).
- **Frontend.** `src/admin/StorageAlerts` is a simple table (type, time, status, detail) with a "mark reviewed" action and a manual refresh button.
- **Scheduling.** The table, `raise_storage_alert` and the worker RPCs are created in step E with the queue. The admin RPCs and the page are built late (step L), after the pin system, before public launch, and do not delay it (Requirement 20.19).

### Privilege and RLS Matrix

Default privileges for `anon` and `authenticated` are revoked in the first migration; the following grants are added back (Baseline 5.2, changed for D-17).

| Table | anon | authenticated | Notes |
|---|---|---|---|
| `pins` | column `SELECT` (without `owner_id`, `pin_design_snapshot`) on public normal pins | same columns on own rows and public normal pins; UPDATE of content columns on own rows | Protected columns via column privileges and trigger; no INSERT/DELETE |
| `pin_registry` | none | none | Counts via RPCs |
| `pin_private_notes` | none | SELECT/INSERT/UPDATE/DELETE on own pin's note | Policy joins `pins.owner_id = auth.uid()` |
| `pin_species` | SELECT if pin readable | SELECT if readable; changes via `set_pin_species` | |
| `species`, `species_aliases` | SELECT approved | SELECT approved | Writes by migrations only |
| `images` | none (via `private.can_read_image`) | none direct | Reads through slots and Storage policy |
| `pin_images` | SELECT if pin readable, slot active, image active | same; owner also sees own reserved slots; UPDATE `sort_order`; DELETE own reference via RPC | |
| `profiles` | none | SELECT own row; `change_username` RPC | Others use `get_public_profile` |
| `user_settings` | none | SELECT/UPDATE own row | |
| `user_pin_designs` | none | SELECT/UPDATE own row (validated by CHECK) | Others use `get_public_profile`, `get_pin_owner_info` |
| `pin_activity_log` | none | none | |
| `restricted_zones` | SELECT | SELECT | |
| `reports`, `moderation_actions`, `moderation_action_items`, `moderation_batch_groups`, `admin_users` | none | none | Admin RPCs only |
| `user_notifications` | none | SELECT own rows where `visible_at is not null` | Writes only inside `private.notify`; read marking via RPC |
| `guest_report_tickets`, `storage_deletion_queue`, `storage_alerts` | none | none | Internal (service role or admin RPCs) |

### Storage Policies (Baseline 5.4)

```sql
-- buckets: pin-images (private), uploads-raw (private, file_size_limit 10485760,
--          allowed_mime_types image/jpeg, image/png, image/webp, image/heic)
create policy pin_images_read on storage.objects for select to anon, authenticated
  using (bucket_id = 'pin-images' and private.can_read_image(name));
-- no insert/update/delete policies for anon/authenticated on pin-images
-- no select policy for anon/authenticated on uploads-raw
```

`private.can_read_image(name)` returns true when the image is `active`, the path is `{image_id}/{token}.webp` equal to `images.storage_path`, and at least one active `pin_images` row belongs to a pin that `private.can_read_pin` allows (public normal pin for Guests; own pins; own favourite copies). Uploads to `uploads-raw` happen only through signed upload URLs for `uploads-raw/{uid}/{image_id}`. Signed read URLs last 10 minutes, are requested in batches and files use `Cache-Control: max-age=600` (Requirement 21.6). The residual window after blocking is a documented Known Limitation (Requirement 21.7). (amended by D-42: the original pin must also be readable by the caller; not yet implemented)

### Pin Design JSON, Palette v1 and "Flötet" (Baseline 3.15, 7)

```json
{ "schemaVersion": 1, "paletteVersion": 1,
  "shapes": [ { "shape": "cone", "color": 0, "size": "M", "rotX": 180, "rotY": 0, "gapAbove": 0 } ] }
```

TypeScript: `src/pin-design/types.ts`, `validatePinDesign(value: unknown): Result`, `palettes/v1.ts` holding the 48 colours in Baseline order (indices never change; a snapshot/checksum test fails on any change, Requirement 6.9), `defaults.ts`. SQL: `is_valid_pin_design`. Shared fixtures `src/pin-design/fixtures/valid/*.json` and `invalid/*.json` are loaded by both the Vitest suite and a pgTAP test, and both must give identical accept/reject results (Requirement 6.6).

Default version 1 "Flötet" (seed migration, `is_active = true`), bottom to top, all three shapes with `gapAbove = 0` (D-21, Requirement 8.3):
1. cone, size M, colour 0, rotX 180, rotY 0, gapAbove 0
2. sphere, size M, colour 9, rotX 0, rotY 0, gapAbove 0
3. cylinder, size S, colour 15, rotX 0, rotY 0, gapAbove 0

Users can still choose gaps in their own designs. Future defaults apply only to new accounts (Requirement 8.4). The padlock and flames are never stored in the design (8.8).

## Key Flows

### Upload Pipeline (Baseline 6.4)

```mermaid
sequenceDiagram
    participant C as Web_Client
    participant R as RPC request_upload
    participant S as Storage uploads-raw
    participant P as Edge process-upload
    participant D as Postgres
    C->>C: decode original (HEIC in browser), apply orientation, scale to at most 2048 px
    C->>R: pin_id, content_type, byte_size (of the scaled file, at most 10 MB)
    R->>D: lock pin FOR UPDATE, check owner, lowest free slot, insert image pending + reserved slot
    R-->>C: image_id + object path, then signed upload URL
    C->>S: upload raw file (local preview shown)
    C->>P: process-upload(image_id) with JWT
    P->>D: claim_image_processing (token, lease 3 min)
    alt processing_in_progress
        P-->>C: processing_in_progress (client may wait until lease end, at most 3 min, then retry once)
    else already_active
        P-->>C: success (idempotent retry)
    else failed
        P-->>C: failed result (image_invalid or processing failed)
    else claimed
        P->>S: read raw, sniff magic bytes
        P->>P: read header dimensions, reject over 2048 px or corrupt
        P->>P: decode, orient, WebP, no metadata (no downscaling)
        P->>S: write pin-images/{image_id}/{token}.webp upsert=false (only if >= 60 s lease left)
        P->>D: activate_image(image_id, token)
        D-->>P: active + enqueue raw_cleanup (and artifact_cleanup for earlier tokens)
    end
```

**Client and server split (D-39, Requirement 17.15 to 17.22).** The Web_Client decodes the selected original (at most 10 MB), applies its orientation and scales it to at most 2048 px before upload; HEIC is decoded in the browser. The server stays the trust boundary: it never trusts the client's scaling or metadata handling and rejects `image_too_large` and `image_invalid` before full decoding where possible. The raw upload is deleted by `raw_cleanup` after processing, so no original stays in Storage. A worker killed by the hosted CPU limit leaves the image `pending` with a valid lease of at most 3 minutes, so a retry returns `processing_in_progress` until the lease expires, unless the processor ended the lease itself (see below).

**Processing Lease and Retry (D-40, Requirement 17.23 to 17.28).** This section records a deviation from Baseline 6.4 (lease length and retry handling). The Baseline file stays unchanged (D-38).

- **Lease length.** The processing lease is 3 minutes (the Baseline value of 10 minutes is replaced). The hosted Edge Function wall-clock limit is 150 s on the free plan, shorter than the lease, so a killed worker always lets the lease expire. The processor writes the processed file only if at least 60 s of the lease remain.
- **`claim_image_processing(image_id)` (service role).** Under `SELECT ... FOR UPDATE` on the image row it returns one of: `claimed` with a new `processing_token` and `processing_lease_until = now() + interval '3 minutes'`, only if `status = 'pending'` and (`processing_lease_until` is null or `< now()`); `processing_in_progress` if a valid lease exists; `already_active` if `status = 'active'`; a failed result (`image_invalid` or `processing_failed`) if `status = 'failed'`. Other statuses return a failed result and claim nothing.
- **`activate_image(image_id, token)`.** Succeeds only when `token` equals the current `processing_token`, `processing_lease_until >= now()` and status is `pending`; otherwise it is refused with a `late_write_refused` Storage_Alert (Requirement 20.12).
- **`fail_image(image_id, token)`.** Used only for permanent errors (`image_invalid`, `image_too_large`). It sets `processing_lease_until = now()`, marks the image `failed`, removes the reservation and enqueues `image_purge`.
- **`release_image_processing(image_id, token)` (new service-role RPC).** Used for transient internal errors. It ends the lease immediately (`processing_lease_until = now()`) when `token` is current, keeps the status `pending` and keeps the reservation, so the single retry can claim a new token without waiting. It deletes nothing and raises no alert on its own.
- **Automatic retry.** The Web_Client calls `process-upload`. On a transient failure (status 546 `WORKER_LIMIT`, any 5xx, or a network error) it calls once more and never a third time. If the first answer was `processing_in_progress`, the client may wait until the lease end (at most 3 minutes) and then retry once. If the first call actually finished, the retry gets `already_active` and `process-upload` returns success without processing again, so the retry is idempotent.
- **Artifacts of earlier tokens.** Each attempt writes to its own path `pin-images/{image_id}/{token}.webp` with `upsert:false`, so a stale file from an earlier token never overwrites the active one. At activation, `activate_image` enqueues `artifact_cleanup` jobs for earlier tokens recorded for the image; the daily reconciler also removes any stray file (Requirement 20.10).
- **Nothing stays stuck.** A `pending` image whose processors keep failing is failed by the existing 3-hour abandoned-upload job, which removes the reservation and enqueues `image_purge`.
- **After final failure.** The Web_Client shows a clear English message (for example "The image could not be processed. Please try again.") and the user may start a new `request_upload`. All ownership, slot limit and quota checks apply to the new request. The stuck reservation is released by `fail_image` or by the 3-hour job; until then it occupies a slot.
- **Caveats (D-40, PV-14).** The 2048 px limit is not fully production-verified; first requests on cold workers may fail from hosted CPU or memory limits. Local processing times do not prove that the hosted 2 s CPU limit is met. Cloud CPU and memory verification is postponed until before publishing.

### Favourite Copy (Baseline 6.2)

```mermaid
sequenceDiagram
    participant C as Web_Client
    participant D as favorite_pin
    C->>D: favorite_pin(original_id)
    D->>D: lock profiles row FOR UPDATE, favourite quota (30 per 24 h)
    D->>D: reject own pin, require normal + public, lock original FOR SHARE
    D->>D: insert registry + favourite pin with design snapshot, copy species
    loop each active slot of an active image
        D->>D: lock image FOR SHARE, require active, insert pin_images active, keep sort_order
    end
    D->>D: favorite_count + 1 (trigger), insert activity log
    D-->>C: new pin id
```

### Image Retirement (Baseline 6.5)

```mermaid
sequenceDiagram
    participant F as Caller function
    participant R as private.retire_image
    participant Q as storage_deletion_queue
    F->>R: image_id, mode (reference or total), reason
    R->>R: SELECT image FOR UPDATE
    alt total removal
        R->>R: status blocked + blocked_reason, delete all pin_images rows
    else ordinary reference removal
        R->>R: count remaining slots under lock
        R->>R: zero left: unreferenced (failed if pending)
    end
    R->>Q: enqueue image_purge ON CONFLICT DO NOTHING (if unreferenced, failed or blocked)
```

Functions that create references lock the image `FOR SHARE` and require `active`, which conflicts with the `FOR UPDATE` above (Requirement 29.4).

### Deletion Queue and Final Pass (Baseline 6.6)

```mermaid
sequenceDiagram
    participant Cr as pg_cron
    participant W as storage-worker
    participant D as Postgres
    participant S as Storage
    Cr->>W: tick via pg_net
    W->>D: claim_deletion_jobs (FOR UPDATE SKIP LOCKED, locked_until now+5 min)
    loop each job
        W->>D: re-check preconditions under lock (job type x image status matrix)
        alt precondition violated
            W->>D: refuse_deletion_job (raise storage alert, delete nothing)
        else ok
            W->>S: delete objects (idempotent)
            alt now >= final_pass_after
                W->>D: finish_deletion_job (raw_path null or status deleted, done_at, resolve job alerts)
            else
                W->>D: keep job open, next_attempt_at = final_pass_after
            end
        end
    end
    Note over W,D: failure: attempts + 1, growing back-off, storage alert after 10 attempts
```

`final_pass_after = greatest(now(), images.upload_window_ends_at, images.processing_lease_until)` is set at enqueue time.

### Account Deletion (Baseline 6.8)

```mermaid
sequenceDiagram
    participant C as Web_Client
    participant A as Supabase Auth
    participant E as Edge delete-account
    participant D as Postgres
    C->>A: signInWithPassword (fresh amr)
    C->>E: delete request with JWT
    E->>E: amr method=password, age <= 300 s (else reauthentication_required)
    E->>D: private.prepare_account_deletion(uid) one transaction
    Note over D: deletion_requested_at, retire_image(account_deleted) for uploaded images, delete pins and copies, purge activity log, null reporter/admin refs, notifications cascade with the user, no administrative notification created (D-45: final design of complete account deletion is task 20.10 and task 30.5)
    E->>A: auth.admin.deleteUser(uid)
    alt failure
        Note over E: hourly retry job for profiles.deletion_requested_at
    end
```

### Admin Pin Removal with Notifications

```mermaid
sequenceDiagram
    participant A as Admin (aal2)
    participant D as admin_remove_pin
    participant N as private.notify
    A->>D: pin_id, report_id, reason, reason_code
    D->>D: assert_admin, insert moderation_actions (action_id = logical_action_id)
    D->>D: BEFORE any delete: collect recipients and name snapshots, original owner from registry plus name of original if the pin row exists, each favourite copy owner with the name of their own copy
    D->>N: pin_removed for original owner, favorite_copy_removed for each copy owner (ON CONFLICT DO NOTHING)
    D->>D: delete original + copies via original_pin_id, retire images uploaded to original (total, admin), set admin_removed_at
    D->>N: image_removed for the uploader only if no row exists yet (conflict key makes the pin notification win)
    D-->>A: done (all in one transaction)
```

### Bulk Privatisation with Notifications

```mermaid
sequenceDiagram
    participant A as Admin (aal2)
    participant B as admin_privatize_pins
    participant G as moderation_batch_groups
    participant N as user_notifications
    loop each batch (at most 500 ids)
        A->>B: zone_id, pin_ids, reason, batch_group_id
        B->>G: create group on first call, reject if finalized (batch_group_finalized), update last_batch_at
        B->>B: lock pins, re-verify public normal pins inside zone, skip others
        B->>B: moderation_actions row + item rows, set private
        B->>N: upsert (owner, batch_group_id) pin_count += n, visible_at stays NULL, no name
    end
    A->>B: admin_finalize_bulk_privatization(batch_group_id)
    B->>N: visible_at = now() for the group, finalized_at = now(), log
    Note over B,N: stale job finalises groups idle for 24 h
```

### Notification Flow in Single-Transaction Admin Actions

`admin_remove_image` inserts the `moderation_actions` row, calls `retire_image(total, 'admin')`, then `private.notify(uploader_id, action_id, 'image_removed', ..., null name)` when `images.uploader_id` is not null; no other user is notified (Requirement 30.5). `admin_dismiss_report` and all user-initiated functions never call `private.notify` (Requirements 30.17, 30.18). The notification is written in the same transaction as the log row (30.12, 30.14).

## Map Zones (D-27, PV-11)

The map-zone selection method is **not locked**. This section defines the method-neutral invariants, three candidate methods and the Z1 comparison spike. The final method is chosen together with the owner after the Z1 results (Requirements 26.15, 26.16, 28.24, 28.25). `get_map_zones` is a working name; the function names, parameters and the split between database and client code are fixed only after that decision, and the allow-list wording in Requirements 2.10 and 26.14 is revisited then.

### Invariants (apply to every candidate, Requirement 26)

1. **Bound.** At most 20 representative pins are visible at once (26.4).
2. **Popularity priority.** Representatives are prioritised by descending Popularity; Popularity is `pin_registry.favorite_count` for public normal pins and 0 for private pins and favourite copies (26.1, 26.2, 26.5).
3. **Deterministic ties.** Equal Popularity is broken by ascending `pin_id` (26.6).
4. **Zoom.** The area represented by one representative gets smaller when the user zooms in (26.7).
5. **Permission and filters.** The server never returns a pin the caller may not see: a Guest gets only public normal pins; a logged-in user gets public pins, own private pins and own favourites (copies and self-favourites), restricted to the categories enabled in the filter. The filter is applied server-side in every candidate. All categories are on by default for a logged-in user with a verified email, can be combined freely and are not persisted between visits (26.8, 26.9, 26.10, 5.7).
6. **Species.** Species aggregation per represented area uses public normal pins only (26.11).
7. **No distance clustering** (26.12). A favourite copy and its public original may both be returned (26.13).
8. **Mode.** Representatives are requested and shown only in Flat_Map_Mode; none in Globe_Mode (26.17, 27.7), so every candidate needs to work only for zoom `PROJECTION_TRANSITION_END` (7) to 18 (`MAP_MAX_ZOOM`). At zoom 7 the viewport covers a large region, which makes the dense-area and scalability scenarios of Z1 more demanding than at higher zoom.

### Candidate A: Geographic zones in the database (Baseline 6.12)

- **Data flow.** The client sends bounding box, integer zoom and filter flags. The database snaps points to a global grid whose cell size depends on the zoom (the formula, for example `360 / 2^(floor(zoom)+1)` degrees, is a test value only, to be calibrated in Z1), picks the top pin per cell by `(popularity desc, pin_id asc)`, orders cells the same way and returns at most 20 representatives with per-zone species aggregates.
- **Permissions.** The query filters by `private.can_read_pin` rules and the filter flags inside the function; nothing reaches the client that the caller may not see.
- **Expected strengths.** Small payload (at most 20 rows), logic written once and testable in pgTAP, zones stay stable while panning because a point's cell depends only on the point and the zoom.
- **Risks.** The grid ignores screen size and aspect ratio, so the 20 representatives may cluster in a few screen areas or leave large screen areas empty; global-grid cells can split a visual cluster at cell borders; DB cost grows with pins per viewport.

### Candidate B: Viewport-based selection on screen cells

- **Data flow.** The database returns all permitted candidate pins in the bounding box with filters applied (`pin_id`, latitude, longitude, popularity, category flags, optional species ids), with a hard safety cap and a `truncated` flag. The client projects coordinates to screen positions, divides the visible map into 20 cells adapted to viewport width, height and aspect ratio (for example 16:9 desktop, portrait mobile) and picks the most popular permitted pin per cell with the same tie rule.
- **Permissions.** Only filtered, permitted rows leave the database; the client performs no permission decision.
- **Expected strengths.** Best visual spread, adapts to any screen shape, no zone-boundary artefacts.
- **Risks.** Payload and client work grow with pins in view (data transfer and scalability at 100k+ pins in dense regions); a cap that truncates by popularity would drop low-popularity cells entirely and break the per-cell guarantee; species aggregation per screen cell needs species ids in the payload; pan stability needs a rule so representatives do not flip when cell borders move with the viewport.

### Candidate C: Hybrid

- **Data flow.** The database returns a limited, geographically spread candidate set (for example the top pins per fine geographic cell; the candidate count is not restricted to 20 where that harms distribution and is an optimisation parameter of Z1). The client projects the candidates and distributes them over 20 viewport cells as in B.
- **Permissions.** Same as B: filters and visibility are applied in the database before any candidate leaves it.
- **Expected strengths.** Bounded payload (tunable) with B's visual distribution; DB work is a bounded query.
- **Risks.** Two moving parts (database selection and client distribution) must agree; candidate count needs tuning per zoom and density; stability depends on both the fine geographic cells and the screen cells; highest implementation complexity.

### Spike Z1: map-zone selection comparison (Requirements 28.16 to 28.25)

Z1 runs in isolation in `spikes/map-zones/`, uses synthetic data only and is not shipped. It runs only after the owner has approved the tasks (28.23) and after the local Supabase environment (step A) and the pin schema (steps C and D) exist. The spike creates its tables in a separate schema `spike_zones` in the local database that is never part of `supabase/migrations/`.

**Synthetic data.**

| Set | Size | Content |
|---|---|---|
| S | 1,000 pins | Smoke set, fast iteration |
| M | 10,000 pins | Typical growth |
| L | 100,000 pins | Scalability |
| XL (optional, database metrics only) | 1,000,000 pins | Upper-bound probe if L shows no strain |

Each set mixes public normal pins (about 80 percent), private pins of 50 simulated users (about 12 percent), favourite copies (about 6 percent) and self-favourites (about 2 percent). Geography: dense clusters (Gaussian around archipelago and lake regions, such as a Stockholm-archipelago-like area) and sparse regions (uniform over Sweden) in the same set, plus a worldwide scatter for a "not only Sweden" case. Popularity follows a Zipf-like distribution (a few pins above 100, many at 0 to 4) with fixed random seeds so all candidates see identical data. The sizes 1,000, 10,000 and 100,000 and the zoom levels below are approved (D-36); the 1,000,000-pin set is run only if motivated to examine database scalability. The mix and geography are technical test choices.

**Scenarios (all candidates, identical conditions).**

| Scenario | Variation |
|---|---|
| Dense and sparse areas | Viewports centred on the densest cluster and on empty regions |
| Zoom levels | 7, 9, 11, 14, 16, 18 |
| Screen sizes and aspect ratios | 1920x1080, 1366x768, 820x1180 tablet portrait, 390x844 mobile portrait |
| Panning | Scripted camera path in fixed steps across cluster borders |
| Fast zoom | Zoom 7 to 18 to 7 repeated with short intervals |
| Category mixtures | Guest; logged-in with all categories; only public; only own private; only favourites; combinations |
| Larger data volumes | Sets S, M, L (and XL for database metrics) |

**Metrics (the eight evaluation items of Requirement 28.21) and how each is measured.**

| Metric | Measurement |
|---|---|
| 1. Response time from database to visible pins | Client timer (`performance.now`) from request start to the frame in which markers are placed, median and p95 over 100 runs per scenario; separate database time from `EXPLAIN (ANALYZE, BUFFERS)` |
| 2. Database load | `pg_stat_statements` (calls, mean and total execution time, shared buffer hits and reads) and `EXPLAIN (ANALYZE, BUFFERS)` plans per candidate and data set; index usage on the GiST index |
| 3. Data transfer | Response size in bytes (uncompressed and gzip) from the HTTP layer, rows per response |
| 4. Visual distribution on screen | Distribution score computed on the projected representatives for each viewport: coverage = occupied cells of a 5x4 (landscape) or 4x5 (portrait) screen grid divided by the number of cells that contain at least one permitted pin; plus minimum pairwise pixel distance and the number of marker pairs closer than 48 px (overlaps) |
| 5. Stability (flicker and jumps) | Replay the panning and zoom-reversal paths in 1 px / 0.05 zoom steps and record the representative set per step; flicker = number of pins that leave and re-enter the set within 10 steps; churn = changed representatives per 100 px of pan; jump = a representative whose screen position changes by more than the camera motion plus 2 px |
| 6. Correct Popularity priority | Compare against an in-memory oracle: no permitted pin with higher popularity (or equal popularity and smaller `pin_id`) may be left out of a cell or of the global top-20 in favour of a selected pin; count violations (must be 0 for the candidate's own guarantee) |
| 7. Scalability | Metrics 1 to 3 plotted against data set size and against pins in view; note the size at which the p95 response time exceeds 300 ms or the payload exceeds 100 kB |
| 8. Implementation complexity | Lines of code, number of moving parts (database function, client module, tuning parameters), expected test count, and a 1 to 5 score agreed with the owner |

All three candidates also run the permission checks: for each scenario the returned ids are compared with the set of pins the simulated caller may see; any other id is a failure (not a score).

**Report.** `spikes/map-zones/REPORT.md` with one table of candidates against the eight metrics per scenario group, charts as images (optional), raw results as JSON in `spikes/map-zones/results/`, a recommendation and the open trade-offs. The report presents results; it does not decide. The owner chooses the method together with the implementer, weighing performance, visual quality, stability and scalability and not only the lowest execution time (Requirement 28.24). The chosen method is then not replaced by another algorithm without owner approval (26.16, 28.25). Step G depends on Z1 and on that decision. If the results suggest a change to a product requirement, it is reported to the owner before any change (28.15).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Prework reflection: criteria on infrastructure wiring (function grants, bucket settings, Docker, spikes, rendering performance, Turnstile calls, email-change blocking) are SMOKE or INTEGRATION tests and have no property. Redundant candidates were merged: the quota windows are one rolling-window property plus one independence property; the "no notification" scenarios are one property; the TS/SQL agreement property subsumes the shared-fixture example test; the favourite counter property covers self-favourites and copy deletion. Map-zone properties are method-neutral on purpose; properties that depend on a cell geometry (grid snapping, screen cells) are added after the owner chooses the method following Z1.

### Property 1: Pin design validation accepts exactly valid designs

*For any* generated valid Pin_Design, the validator accepts it, and *for any* valid design with exactly one change (unknown key, `rotZ`, position field, shape count 0 or 4, shape name outside the nine, colour outside 0 to 47 or non-integer, size outside S/M/L, rotation not a multiple of 15 or outside 0 to 345, `gapAbove` outside 0 to 2, wrong version), the validator rejects it.

**Validates: Requirements 6.1, 6.2, 6.3, 6.4**

### Property 2: TypeScript and SQL validators agree

*For any* generated JSON value (valid designs, mutated designs, arbitrary JSON), `validatePinDesign` and `is_valid_pin_design` return the same accept/reject result, and a write of a rejected value to `user_pin_designs` or `pin_design_defaults` fails.

**Validates: Requirements 6.5, 6.6, 6.7**

### Property 3: Pin design round trip

*For any* valid Pin_Design, serialising then parsing gives an equal design, and storing it in `user_pin_designs` then reading it back gives a design with unchanged shapes, colours, sizes, rotations and gaps.

**Validates: Requirements 6.11**

### Property 4: Pin layout stacks shapes on the common axis

*For any* valid Pin_Design, `computePinLayout` places every bounding-box centre on x = 0 and z = 0, orders shapes bottom to top as in the array, makes each shape's bottom equal the previous top plus the gap given by the `gapAbove` of the previous shape, and uses a height derived from the bounding box after rotation.

**Validates: Requirements 7.5, 7.6**

### Property 5: Username validation and case-insensitive uniqueness

*For any* string, the username is accepted exactly when it has 3 to 20 characters from `A–Z a–z 0–9 _` and no existing username equals it ignoring case; the same rule applies to registration and to `change_username`.

**Validates: Requirements 3.2, 3.3, 4.5**

### Property 6: Username change limit

*For any* user and any elapsed time since `username_changed_at`, `change_username` with a valid new name succeeds exactly when at least 30 days have passed (or no earlier change exists), and a successful change records the change time.

**Validates: Requirements 4.4, 4.6**

### Property 7: Design propagation and snapshot stability

*For any* user with normal pins and favourite copies, changing the personal design changes the design returned for every normal pin of the user and leaves every stored favourite-copy `pin_design_snapshot` unchanged; editing an original pin leaves every favourite copy of it unchanged.

**Validates: Requirements 8.5, 8.6, 14.9**

### Property 8: Restricted-area rule on every write path

*For any* point, zone set and write path (RPC insert, visibility change, direct latitude/longitude update), a write that results in a public pin at a point intersecting a currently valid restricted zone is rejected with `restricted_area`, and any write that results in a private pin is accepted; existing public pins are unchanged when a zone is added.

**Validates: Requirements 10.1, 10.2, 10.3, 10.5, 25.8**

### Property 9: Private notes are never exposed

*For any* pin and note, only the pin owner can read the note through any table, function or Storage path; other users and Guests see nothing, and deleting the pin deletes the note.

**Validates: Requirements 11.2, 11.4, 11.5**

### Property 10: Species prefix search

*For any* species register and any prefix of an approved species' official name or alias (any letter case, accents kept as typed), `search_species` returns that species, and it never returns species with status `draft`.

**Validates: Requirements 12.2, 12.3, 12.4**

### Property 11: Publish quota over rolling windows

*For any* sequence of publish events with timestamps, a new publish is accepted exactly when fewer than 10 events lie in the preceding 24 hours and fewer than 40 in the preceding 7 days; and *for any* 20 parallel publishes by one user, exactly 10 are accepted.

**Validates: Requirements 13.1, 13.5, 13.9, 29.1**

### Property 12: Quotas are separate and count re-creations

*For any* mix of private creations and favourite copies, each of the two kinds is limited to 30 per 24 hours independently of the other and of the publish quota, and re-creating a copy of the same original after deleting it counts as a new event.

**Validates: Requirements 13.2, 13.3, 13.4, 13.6**

### Property 13: Edits, deletions and self-favourite toggles consume no quota

*For any* user state and any sequence of pin edits, pin deletions and `toggle_own_favorite` calls, the number of counted quota events and every remaining-quota value is unchanged.

**Validates: Requirements 13.7, 13.8, 15.3**

### Property 14: Favourite copy invariants

*For any* public normal pin of another user, `favorite_pin` creates exactly one private favourite copy that carries the original's name, coordinates, description, permit fields, species relations and the creator's design snapshot; a second call for the same original fails; the copy can never become public or a normal pin; and the copy is readable only by its owner.

**Validates: Requirements 14.1, 14.2, 14.6, 14.7, 14.13, 12.7**

### Property 15: Only active images are copied

*For any* original pin with slots in states reserved or active and images in any status, the copy references exactly the active slots whose image status is `active`, keeps their sort order and holds no reserved slot.

**Validates: Requirements 14.3**

### Property 16: `favorite_count` equals the real count

*For any* sequence of favourite-copy creations and deletions, self-favourite toggles and original deletions, `pin_registry.favorite_count` of each original equals the number of existing favourite copies pointing at it, and self-favourites never contribute.

**Validates: Requirements 14.11, 15.6, 26.1**

### Property 17: Self-favourite toggle is an involution

*For any* normal pin of the caller, toggling `is_favorite` twice restores the original state, creates no pin row, and leaves the pin editable; toggling on another user's pin or on a favourite copy is rejected.

**Validates: Requirements 15.1, 15.2, 15.5, 15.7**

### Property 18: Protected writes are rejected

*For any* authenticated user, any direct update of `owner_id`, `pin_type`, `original_pin_id`, `visibility`, `pin_design_snapshot` or `is_favorite`, and any direct insert into `pins` or `pin_images`, is rejected and leaves the data unchanged.

**Validates: Requirements 2.14, 2.15, 2.16**

### Property 19: A pin never holds more than seven images

*For any* number of concurrent upload reservations and inherited references on one pin, the pin ends with at most 7 slots, each with a unique `sort_order` in 0 to 6, and every request beyond that fails with `image_limit_reached`.

**Validates: Requirements 17.3, 18.1, 18.2, 29.2, 29.3**

### Property 20: Image lifecycle moves only forward

*For any* pair of image statuses, an update succeeds exactly for the transitions `pending → active|failed|blocked`, `active → unreferenced|blocked` and `failed|unreferenced|blocked → deleted`, and a `deleted` image row is never removed.

**Validates: Requirements 19.1, 19.2**

### Property 21: Total removal leaves no references

*For any* image referenced by any set of pins, after "Delete image everywhere", administrator removal or account deletion of the uploader, the image is `blocked` with the matching reason, no `pin_images` row references it, and any later attempt to reference it fails with `image_unavailable`, including attempts running in parallel with the removal.

**Validates: Requirements 16.3, 16.4, 16.5, 19.6, 19.8, 19.11, 19.12, 29.4**

### Property 22: Reference removal keeps shared files

*For any* image shared by several pins, removing one pin's reference or deleting one pin leaves the image active and readable by the other pins, and only the removal of the last reference makes it `unreferenced` (or `failed` if it was `pending`).

**Validates: Requirements 18.5, 18.6, 19.3, 19.4**

### Property 23: Final-pass time

*For any* enqueue time, upload window end and processing lease end, `final_pass_after` equals the greatest of the three, and a job is completed only when the current time is at or after that value.

**Validates: Requirements 20.3**

### Property 24: Deletion job preconditions

*For any* job type, image status, slot presence, object path and lease state, the worker deletes objects exactly when the precondition table holds (for example `image_purge` only for `unreferenced|blocked|failed|deleted` images with no slots; `artifact_cleanup` only for a well-formed path that differs from `storage_path` and is not held by a valid lease) and otherwise refuses the job, deletes nothing and records a Storage_Alert.

**Validates: Requirements 20.4, 20.5, 20.6, 20.7, 20.13**

### Property 25: Reconciler classification

*For any* storage object older than 24 hours and any image status, the reconciler schedules exactly the job given by the classification table, or an alert without deletion when the image id is unknown, and files younger than 24 hours are never scheduled.

**Validates: Requirements 20.10, 20.11**

### Property 26: Storage alert review never resolves or deletes

*For any* Storage_Alert and any sequence of `admin_mark_storage_alert_reviewed` calls by an Admin with an MFA_Session, `reviewed_at` equals the time of the first call, `resolved_at` is unchanged, no file or queue row is deleted, and the same calls by `anon`, a user or an Admin without MFA_Session are rejected; `resolved_at` is set only when the underlying job completes or reconciliation no longer finds the issue.

**Validates: Requirements 20.14, 20.15, 20.16, 29.21**

### Property 27: Re-authentication freshness

*For any* set of authentication-method entries and request time, account deletion proceeds exactly when an entry with method `password` has an age of at most 300 seconds, otherwise the request fails with `reauthentication_required` (entry format pending verification PV-2).

**Validates: Requirements 22.1, 22.2**

### Property 28: Account deletion outcome

*For any* user with pins, favourite copies, uploaded images referenced by other users' copies, notifications and activity log rows, account deletion removes the user's pins, copies, notifications and activity rows, blocks the user's images with reason `account_deleted` and removes them from all pins, keeps other users' copies with their remaining place data, keeps `pin_registry` rows with `owner_id` cleared and keeps moderation logs. (partly superseded by D-43 and D-45: registry owner_id is cleared and the row purged when unused; images are not left ctive)

**Validates: Requirements 16.5, 16.6, 16.7, 22.3, 22.4, 22.6, 22.8, 22.9**

### Property 29: Guest report tickets are single-use, expiring and rate-limited

*For any* sequence of ticket requests and report submissions with timestamps and IP hashes, a ticket is issued exactly when the IP hash has fewer than 5 tickets in the previous 60 minutes and fewer than 20 in the previous 24 hours (otherwise `quota_exceeded`); a ticket is accepted by `submit_report` at most once and only within 10 minutes of issue (otherwise `invalid_ticket`); a report is stored with status `open` only for reasons `illegal` or `privacy` with a contact email and a description of at most 1000 characters; logged-in reports are never subject to ticket or IP checks; and no stored value equals or contains a raw IP address.

**Validates: Requirements 23.1, 23.2, 23.3, 23.4, 23.5, 23.6, 23.12, 23.13, 23.15**

### Property 30: Flame level mapping

*For any* popularity value, `flameLevel` returns none for 0 to 4, small orange for 5 to 24, stronger orange for 25 to 99 and blue for 100 or more, and the popularity used for private pins and favourite copies is 0.

**Validates: Requirements 26.2, 26.3**

### Property 31: Representatives are bounded and prioritised by popularity

*For any* set of pins, viewport, zoom and filter selection, and for whichever selection method the owner chooses, the returned representatives number at most 20; are ordered by descending popularity with ties by ascending `pin_id`; contain no permitted pin that has higher priority than an omitted representative within the same represented area; and repeating the request with unchanged data returns an identical result.

**Validates: Requirements 26.4, 26.5, 26.6, 26.7**

### Property 32: Representatives never exceed the caller's permissions or filters

*For any* caller (Guest, logged-in user, owner of private pins and copies) and any filter selection, every returned pin is a pin the caller may see and belongs to an enabled category: a Guest receives only public normal pins, other users' private pins and copies never appear, and a category switched off contributes no pin.

**Validates: Requirements 26.8, 26.9, 26.10**

### Property 33: Zone species come from public normal pins only

*For any* data set containing public, private and favourite pins with species, the species aggregated for a represented area equal the species of the public normal pins of that area and ignore private pins and favourite copies.

**Validates: Requirements 26.11**

### Property 34: Pins and zone requests exist only in Flat_Map_Mode

*For any* sequence of zoom values and camera events, pins are shown and map-zone requests are issued only while `zoom >= PROJECTION_TRANSITION_END`; at every zoom below that value, including the back of the globe and the transition range, no pin is shown and no request is issued; a response that arrives after the mode changed is discarded.

**Validates: Requirements 26.17, 27.6, 27.7, 27.8, 27.9**

### Property 35: Profile read exposes only permitted fields and no account list

*For any* data set of users (with and without public pins, with private pins, favourite copies, notes and settings) and any username, `get_public_profile` returns either no row or exactly the username and the personal design of a confirmed account, `get_profile_favorite_total` equals the sum of `favorite_count` over that user's public normal pins, `get_pin_owner_info` returns data only for public normal pins and the caller's own copies and at most 50 pins per call, and no allow-listed function or view returns accounts without an exact key.

**Validates: Requirements 4.1, 4.7, 4.9, 4.10, 8.9, 8.10, 8.11, 8.12, 29.18, 29.19**

### Property 36: At most one notification per recipient per logical action

*For any* sequence of admin actions, including multi-batch bulk privatisations and pin removals that also remove images, no recipient has two notifications with the same `logical_action_id`, and when a pin removal and its image removals affect the same user, the notification kind is `pin_removed` or `favorite_copy_removed`.

**Validates: Requirements 30.7, 30.11, 29.11**

### Property 37: Pin removal notifies exactly the affected owners

*For any* original pin with any set of favourite copies, `admin_remove_pin` creates one notification for the original owner if that account exists and one for the owner of each deleted copy, none for anyone else, none containing a reporter identity, and recipients are determined before deletion; `admin_remove_image` notifies only `images.uploader_id` if that account exists.

**Validates: Requirements 30.2, 30.3, 30.4, 30.5, 30.6, 30.16, 29.13, 29.14**

### Property 38: Pin-name snapshot rules

*For any* pin removal, every created notification has `pin_name_snapshot` of at most 80 characters that equals the name of a pin owned by the recipient (the original for the original owner, the recipient's own copy for a copy owner), is null when no name is available, and is null for `image_removed` and `pins_privatized` notifications; the snapshot is returned only to its recipient; and the rendered notification shows any snapshot string, including markup, as literal text.

**Validates: Requirements 30.28, 30.29, 30.30, 30.31, 30.32, 30.33, 29.22**

### Property 39: Bulk notification count equals privatised pins

*For any* set of batches sharing one `batch_group_id`, after finalisation each affected owner has exactly one notification whose `pin_count` equals the number of that owner's pins actually privatised across all committed batches, no per-pin notification exists, a rolled-back batch adds nothing, and a batch submitted after finalisation is rejected.

**Validates: Requirements 25.9, 30.8, 30.9, 30.10, 30.13, 29.12**

### Property 40: User actions and dismissals create no notification

*For any* removal of an image from one's own gallery, "Delete image everywhere", deletion of own pins, account deletion or report dismissal, the notification table is unchanged.

**Validates: Requirements 30.17, 30.18, 29.15**

### Property 41: Read-once retention

*For any* notification and any sequence of read and re-read events, `first_read_at` equals the time of the first read and never changes afterwards, unread notifications are never deleted by the cleanup job, and a read notification is deleted exactly when at least 30 days have passed since `first_read_at`; moderation logs are unchanged by the cleanup.

**Validates: Requirements 30.20, 30.21, 30.23, 30.24, 30.25, 29.16**

### Property 42: Notification isolation

*For any* notification, only its recipient can read it and only after it is visible, and any direct insert, update or delete by users and Guests is rejected, except marking the recipient's own visible notification as read through `mark_notification_read`.

**Validates: Requirements 30.1, 30.19, 30.22, 29.17, 2.19**

### Property 43: Processing lease and idempotent retry

*For any* sequence of `claim_image_processing`, `release_image_processing`, `fail_image` and `activate_image` calls with arbitrary tokens, times and interleavings on one image, at most one lease is valid at any time; a new token is granted only when the image is `pending` and the previous lease has expired or was ended by release or failure; `activate_image` succeeds only with the current token and an unexpired lease, and at most once; a claim on an `active` image returns `already_active` without changing the image; and every granted lease ends at most 3 minutes after its grant.

**Validates: Requirements 17.7, 17.23, 17.25, 17.26, 17.27**

## Error Handling

Business errors use the Stable_Error_Codes of Requirement 2.13 as the SQL exception message with a custom SQLSTATE class `FK`, no internal details. The Web_Client maps each code to a user message.

| Code | Raised by | Condition |
|---|---|---|
| `quota_exceeded` | `create_pin`, `set_pin_visibility`, `favorite_pin`, `issue_guest_report_ticket` | Rolling-window limit reached, including the guest-report IP limit (5 per hour, 20 per 24 hours) |
| `not_owner` | pin, image, notification RPCs | Caller does not own the target, or is not the uploader |
| `restricted_area` | trigger `pins_restricted_zone` | Public write inside a valid restricted zone |
| `image_unavailable` | `favorite_pin`, reference creation | Image not `active` |
| `image_limit_reached` | `request_upload`, `favorite_pin` | All seven slots used |
| `own_pin_use_toggle` | `favorite_pin` | Caller favourites own pin |
| `reauthentication_required` | `delete-account` | No password `amr` entry within 300 s |
| `processing_in_progress` | `claim_image_processing` | Valid lease exists |

Extension codes `image_too_large` (SQLSTATE `FK014`) and `image_invalid` (SQLSTATE `FK015`), approved with D-39 (X21): `process-upload` rejects an image whose longest side exceeds 2048 px with `image_too_large`, and an invalid, truncated or corrupt file with `image_invalid`, even if a decoder could partly recover it. Both leave the image in the failure path of "Processing failures" below.

Extension codes (owner approved as X11, see below): `invalid_ticket` (failed Turnstile verification, or missing, used or expired guest ticket), `batch_group_finalized`, `username_taken`, `username_change_too_soon`, `invalid_username`. No extra code was needed for rejected guest reports: the IP limit uses `quota_exceeded` and every ticket or Turnstile problem uses `invalid_ticket`. The Edge Function `submit-guest-report` does not reveal which Turnstile check failed.

Further handling:

- **Authorization failures.** A null `auth.uid()` raises SQLSTATE `28000`; non-admin or non-MFA calls to admin functions (including the storage-alert RPCs) raise SQLSTATE `42501`. No detail on whether the target exists is returned.
- **Profile lookups.** A username that does not exist, belongs to an unconfirmed or deletion-requested account, or is malformed returns no row, identical in all three cases, so the response does not distinguish them.
- **Processing failures.** `process-upload` calls `fail_image` (status `failed`, reservation removed, `image_purge` enqueued, Storage_Alert of type `processing_failed`) and returns a generic error; the client shows the slot as failed and offers a retry as a new upload. A lease-expired processor is refused by `activate_image` (alert `late_write_refused`); the stray file is cleaned by `artifact_cleanup` or the reconciler (Requirement 20.12).
- **Queue failures.** Jobs retry with growing back-off; after 10 attempts a Storage_Alert `job_max_attempts` is raised and the job stays open (Requirement 20.2).
- **Account deletion failure.** If `auth.admin.deleteUser` fails after `prepare_account_deletion` committed, `deletion_requested_at` stays set and the hourly job retries (Requirement 22.7).
- **Storage image read failure.** An expired signed URL makes the client re-request URLs in a batch; a missing image shows a placeholder.
- **Notification rendering.** A missing `pin_name_snapshot` shows generic text; a snapshot is never interpreted as markup.
- **Renderer failure.** If WebGL initialisation fails, the Pin_Renderer reports it and the map continues without 3D pins; this is also an S1 risk. A response arriving after the map left Flat_Map_Mode is discarded.

### Email Change Verification (PV-9, D-23, Requirements 3.9, 3.11, 3.12)

Email change must be unavailable also for direct Supabase Auth API calls. Hiding the function in the Web_Client is not sufficient. No solution is pre-decided here. Step A verifies in the local Supabase version, and later in a cloud project with the same migrations, whether the Platform can enforce it. Candidate checks only:

1. Attempt an email change with an authenticated session through the Auth API (`updateUser({ email })`) and record whether it succeeds, requires confirmation, or is rejected.
2. List the Auth configuration options that relate to email change (for example secure email change and double confirmation) and check whether any of them turns the feature off rather than only changing the confirmation flow.
3. Check whether Auth hooks available in this Supabase version can reject the request, and whether they apply to updates and not only to sign-up.
4. Check whether a database-level guard on the `auth` schema (for example a trigger that rejects changes of the stored email or of the pending-email columns) is possible in the local and in the cloud setup, and what it would do to Auth internals and to administrative changes by `service_role`.
5. Check parity between the local stack and a cloud project, because both must behave identically (D-1).

If none of these can block the call, the finding is reported to the owner and the project waits for an owner decision (Requirement 3.12). A test for rejection through the direct Auth API is added if a mechanism exists (Requirement 29.23).

## Testing Strategy

Property-based testing applies to this feature for the pure and database-level logic (validators, layout, quota windows, lifecycle, queue decisions, ticket and notification rules, profile read shape, method-neutral zone invariants, pin visibility by zoom). It does not apply to infrastructure wiring (grants, bucket configuration, cron schedules), visual output (renderer appearance, background themes, padlock and flame art), HEIC decoding, Turnstile, email-change blocking or rendering performance; those use smoke tests, integration tests, spike reports and manual tests.

### Property-Based Tests

- Library: **fast-check** with Vitest for TypeScript logic (Properties 1, 3, 4, 23, 24, 25, 27, 30, 34, and the client side of 5 and 38). Database-level properties (2, 5 to 22, 26, 28, 29, 31 to 33, 35 to 37, 39 to 42) run as fast-check suites in a separate `npm run test:db` target against the local Supabase stack, each iteration inside a transaction that is rolled back, with simulated users via `SET LOCAL role` and `request.jwt.claims` (`aal1`/`aal2`). pgTAP covers the same rules as fixed example tests.
- Each property is one property-based test, with at least 100 iterations, and carries the tag `Feature: accounts-and-pins, Property N: <property text>`.
- No property-based testing framework is written from scratch.
- Properties 31 to 33 are written against a reference oracle and run against the candidate chosen after Z1; during Z1 the same oracle is the permission and priority check of the spike.

### pgTAP (`supabase test db`)

As in Baseline 10: full RLS matrix for `anon`, owner, other user, recipient, Admin with `aal2` and Admin with `aal1`; manipulation attempts; quotas; restricted areas; deletion scenarios (Baseline 3.4); account deletion; bulk privatisation; image lifecycle and queue matrices.

Meta-tests: every SECURITY DEFINER function has empty `search_path`; `has_function_privilege` for `anon`/`authenticated` equals the allow-list exactly; RLS enabled on every table including `user_notifications`, `moderation_batch_groups`, `guest_report_tickets` and `storage_alerts`; `favorite_count` equals the real count; no `public` view or materialized view is readable by `anon`/`authenticated` unless `security_invoker` is set and none reads profile tables; no `SELECT` grant for `anon`/`authenticated` on `profiles` (other than own-row policy for `authenticated`), `user_settings`, `user_pin_designs`.

Profile privacy tests (Requirement 29.18, 29.19): as `anon` and as another user, direct `select` on the three tables and on `pin_registry` and `pin_private_notes` fails or returns no rows; for a user without public pins `get_public_profile` returns exactly username and design; no email, private pin, copy, note or setting is reachable; `get_pin_owner_info` omits private and foreign-copy pins and rejects more than 50 ids; unconfirmed and deletion-requested accounts return no row; no allow-listed function lists accounts.

Notification additions: recipients of `admin_remove_pin` and `admin_remove_image`, priority of the pin notification, name snapshot for original owner and for copy owner (their own copy's name), null snapshot when the original was voluntarily deleted, no snapshot on image and bulk kinds, CHECK rejects a snapshot on other kinds, bulk group with three batches and finalisation, batch after finalisation rejected, stale finalisation, unread retention, 30-day deletion after first read, re-read does not extend, only recipient can read, hidden rows invisible, moderation logs unchanged by cleanup and by account deletion.

Guest report additions: ticket consumed atomically (two parallel `submit_report` calls with one ticket give one report), expired ticket rejected, 6th ticket within an hour and 21st within 24 hours rejected with `quota_exceeded`, tickets purged after 24 hours, no raw IP stored anywhere, logged-in user not limited.

Storage alert additions: admin RPCs reject `anon`, user and `aal1` admin; marking reviewed leaves `resolved_at` null and deletes no object or job; job completion sets `resolved_at`; `detail` contains no token-like string.

### Concurrency Script

Run against the local stack as in Baseline 10: 20 parallel publishes accept exactly 10; 8 parallel uploads reserve exactly 7 slots; a copy with 5 inherited images and 3 parallel uploads accepts exactly 2; blocking versus favouriting; activation versus "Delete image everywhere" and versus pin deletion (repeated); favouriting versus deleting the same original; two `process-upload` calls activate once; two workers never process one job twice. Additions: two parallel bulk batches of one group give the exact summed `pin_count`; 10 parallel ticket requests from one IP hash issue exactly 5.

### Vitest Component and Unit Tests

Component tests use a mocked Supabase client (Requirement 29.10): auth forms and verification notice, pin forms and the exact publication notice (compared with `PUBLICATION_NOTICE`), species autocomplete, gallery states (pending preview, processing, failed), favourites confirmation, profile and settings, notifications bell (text from fields, plain-text rendering of a snapshot containing markup), Pin Creator controls, storage-alert list with manual refresh and mark-reviewed. Unit tests: palette v1 snapshot/checksum (Requirement 6.9), "Flötet" default with all `gapAbove = 0`, the shared fixture files, `flameLevel`, `isFlatMapMode` at zoom 0, 4.99, 6.99, 7 and 18 (read through `PROJECTION_TRANSITION_END`, not a literal), and the pin-layer controller with the mocked map (no request below zoom 7, response discarded after leaving flat mode, both map themes keep the projection expression).

### Integration, Spikes and Manual Tests

- **Spike S1** (isolated in `spikes/3d-pins/`, synthetic data) compares approach A (MapLibre custom layer with Three.js in the shared WebGL context) and approach B (separate Three.js canvas overlay positioned with `map.project()`) and produces the report required by Requirement 28.8; PV-4 is resolved there. Scenarios: idle; continuous panning in Flat_Map_Mode; zooming across zoom levels 7 to 18 within Flat_Map_Mode; fast zoom reversals; tilt 0 to 60 degrees (spike only); rotation; placement accuracy against `map.project()` within 1 px; and **hide/show correctness at the globe-to-flat transition (zoom 5 to 7)**: crossing zoom 7 in both directions, including fast reversals between 6.9 and 7.1, verifies that no pin is drawn in any frame with zoom below 7 and that the rendered projection is fully mercator at zoom 7 with no frame lag, that pins appear only after the transition is complete and disappear on the same event when leaving, and that no flicker occurs in either direction (frame-by-frame capture of pin visibility against the rendered projection). There is no back-of-globe check and no rendering through the transition (D-28). The same spike answers the verification items in "Globe Mode and Pin Visibility" and the exposure of projection data to custom layers.
- **Spike Z1** (isolated in `spikes/map-zones/`, synthetic data) as described under "Map Zones".
- **Spike E0** verifies HEIC, signed upload URL lifetime (PV-3), Edge Function limits and `upsert:false`; PV-1 is resolved there.
- **F-verification** checks the `amr` claim (PV-2) in the local Supabase version. **Step A** checks email-change blocking (PV-9).
- Image size and corruption tests (D-39): `process-upload` rejects an image with longest side above 2048 px (for example 2049 px) with `image_too_large`, and truncated, corrupt and wrong-magic-byte files with `image_invalid`, without server downscaling; it accepts 2048 px and applies EXIF orientation when still present, and the output carries no EXIF or GPS. Client unit tests cover downscaling to at most 2048 px on the longest side (aspect ratio kept, smaller images unchanged, orientation applied, original never uploaded at full size) with a mocked decoder; real HEIC decoding stays a manual test (PV-1).
- Integration tests (1 to 3 examples): `process-upload` with real JPEG, PNG, WebP files; Storage policy read for owner, other user and Guest; worker with cron tick; Turnstile test keys for `submit-guest-report`.
- Manual browser tests: registration, verification, password reset, admin MFA login, pin layer visible only after the flat transition and hidden when returning to the globe, Pin Creator preview, notification display, storage-alert list, reduced motion and globe transition still working.

### GDPR Review (D-4, D-31, Requirement 22.10)

A separate documented review runs before public deployment with real users' personal data and does not block local development. It covers personal data, Favorite_Copies retained after the original owner deletes content or the account, image handling, account deletion and retention periods, including the notification pin-name snapshots (a pin name copied into the notification, kept up to 30 days after reading) and the salted IP hashes (kept 24 hours) and guest contact emails (deleted 30 days after closing). The current solution stays until the review says otherwise.

## Implementation Order

The order follows Baseline 9, with Z1 inserted before G and the storage-alert overview moved late.

| Step | Content | Depends on | Review |
|---|---|---|---|
| A | Docker Desktop, Supabase CLI, `supabase/` folder, config (email confirmation on), pgTAP setup, `.env.example`, meta-tests; PV-9 email-change verification | separate installation approval | yes (PV-9 result) |
| B | Auth, `profiles` (no avatar), `user_settings`, `user_pin_designs`, `pin_design_defaults`, P1 design validation (TS + SQL), palette v1, "Flötet", `private` schema, grants, `assert_admin`, `assert_user`, profile RPCs | A | yes |
| S1 | 3D spike, in parallel with C | Three.js (installed only on explicit owner permission) | yes (results) |
| C | `pin_registry`, `pins`, species + aliases + seed migration and provenance file, notes, quotas, restricted-area trigger, `get_pin_owner_info`, `list_profile_pins` | B | |
| D | Favourite copies, self-favourite, counters | C | yes |
| Z1 | Map-zone comparison spike (`spikes/map-zones/`) | D, approved tasks | yes (results and owner decision) |
| E0 | Image-processing spike | A | yes (results) |
| E | Upload pipeline, Storage policies, queue, reconciliation, `storage_alerts` table and worker RPCs, "Delete image everywhere" | D, E0 | |
| F | Reports, tickets and `submit-guest-report`, admin functions with MFA, bulk privatisation with batch groups, `user_notifications`, notification RPCs and cron jobs, account deletion | E | yes |
| G | Map-zone implementation using the method chosen after Z1 (function names and split fixed then) | D, Z1 and owner decision | |
| P2/P3 | Shared renderer (per S1), flat-map-mode controller and Pin Creator editor | B, S1 | |
| H | Frontend: auth UI, pin layer, forms, species autocomplete, gallery, favourites, profile, notifications UI | C to G, P2/P3 | yes |
| L | Storage-alert admin RPCs and page (`admin_list_storage_alerts`, `admin_mark_storage_alert_reviewed`, `src/admin/StorageAlerts`); built after the pin system and before public launch; must not delay it | E, F | yes |
| Before launch | GDPR review (separate documented task), storage strategy evaluation | | owner |
| Later | Remaining map controls in `world-map-foundation`; the separate review of the globe-to-flat transition implementation (D-32) | | |

The S1 fallback rule: if real 3D pins miss the targets, the owner decides about pre-rendered icons; the design does not switch by itself (Requirement 27.4).

## Traceability Matrix

| Requirement | Design sections |
|---|---|
| 1 Local environment | Architecture (Schema and Trust Layout), Implementation Order A |
| 2 Database security | Function Security Checklist, RPC Catalogue, Privilege and RLS Matrix, Testing Strategy (meta-tests), Properties 18, 42 |
| 3 Registration, email change | Accounts, Settings, Designs (sign-up trigger), Email Change Verification, Property 5 |
| 4 Profiles | Profile Access Mechanism, Accounts, Settings, Designs, Frontend Modules, Properties 5, 6, 35 |
| 5 Settings | `user_settings`, Map Zones (filters not persisted), Baseline Extensions (X3) |
| 6 Pin design model | Pin Design JSON, `is_valid_pin_design`, Properties 1, 2, 3 |
| 7 Pin Creator | Pin_Renderer Interface, Frontend Modules, Property 4 |
| 8 Default pin and propagation | Accounts, Settings, Designs, Pin Design JSON ("Flötet" gaps 0), Profile Access Mechanism, Properties 7, 35 |
| 9 Pin CRUD | RPC Catalogue, Identity and Pins, Frontend Modules |
| 10 Restricted areas, publication notice | Quotas, Restricted Areas, Moderation, Admins; Publication Form Notice; Property 8 |
| 11 Private notes | Identity and Pins, Privilege Matrix, Property 9 |
| 12 Species | Species (seed and provenance file), RPC Catalogue, Property 10 |
| 13 Quotas | RPC Catalogue, Properties 11, 12, 13 |
| 14 Favourite copies | Favourite Copy flow, Properties 14, 15, 16 |
| 15 Self-favourites | RPC Catalogue, Properties 13, 16, 17 |
| 16 Deletion outcomes | Image Retirement flow, Account Deletion flow, Properties 21, 28 |
| 17 Upload | Upload Pipeline flow, Edge Functions, Property 19 |
| 18 Image limits | Images, Properties 19, 22 |
| 19 Lifecycle and removal | Images, Image Retirement flow, Properties 20, 21, 22 |
| 20 Cleanup, reconciliation, alerts (20.1 to 20.12) | Deletion Queue flow, Scheduled Jobs, Properties 23, 24, 25 |
| 20 Storage alert overview (20.13 to 20.19) | Storage Alerts and Admin Overview, RPC Catalogue, Implementation Order L, Property 26 |
| 21 Storage privacy | Storage Policies |
| 22 Account deletion, GDPR review | Account Deletion flow, GDPR Review, Properties 27, 28 |
| 23 Reports (23.1 to 23.15) | Guest Report Tickets, Edge Functions, Error Handling, Property 29 |
| 24 Administrators | RPC Catalogue, Admin Pin Removal flow |
| 25 Bulk privatisation | Notifications and Bulk Groups, Bulk flow, Property 39 |
| 26 Popularity and map zones | Map Zones (invariants, candidates), Globe Mode and Pin Visibility, Properties 30 to 34 |
| 27 3D pins on the map | Pin_Renderer Interface, Globe Mode and Pin Visibility, S1 scenarios, Implementation Order, Property 34 |
| 28 Technical spikes | Map Zones (Z1), Testing Strategy (S1, E0, F, Z1), Implementation Order |
| 29 Verification | Testing Strategy, Properties 11, 19, 21, 26, 35 to 42 |
| 30 Notifications (30.1 to 30.34) | Notifications and Bulk Groups, flows, Properties 36 to 42 |

## Deletion and Retention Decisions (D-41 to D-47)

These decisions supersede the keep-forever and keep-images rules of Baseline 4.1, 4.3 and 4.7. Migrations through `20261120110000` do not implement them yet. This section lists the decided rule and the current implementation deviation per data type. The work is in tasks.md, task 30.

| Data type | Decided rule | Current implementation deviation |
|---|---|---|
| Original pin deleted by owner (D-41) | Pin and images removed permanently, files deleted from Storage, no opt-in choice. Copies keep text, position and species | `delete_own_pin` dereferences images (`retire_image` with `reference`) unless `p_delete_images_everywhere` is true, so copies keep the images |
| Image access for copies (D-42) | Public to private: only the owner keeps image access. Public again: access returns | `private.can_read_image` allows reads through any active slot, so copies keep seeing images after the original goes private |
| `images` rows (D-43) | Drop `uploader_id` when no longer needed; purge `deleted` rows after 30 days (preliminary) when nothing depends on them | `images` keep `uploader_id`; `images_forward_only` blocks all DELETE; no purge |
| `pin_registry` rows (D-43) | `owner_id` cleared after deletion; purge when unused; minimal tombstone (`id`, `deleted_at`, `admin_removed_at`) while needed | Rows are kept and `owner_id` stays until account deletion |
| `storage_deletion_queue`, `storage_alerts` (D-44) | Completed jobs 30 days, resolved alerts 90 days; no user ids in alert text | No retention; `storage_alerts.detail` may contain `{uploader_id}` and `{image_id}` |
| Reports and moderation logs (D-44) | Closed reports 90 days after closing; moderation logs at most 12 months, minimised; activity log keeps 30 days | Moderation logs are never deleted (24.10 superseded); report purge not implemented |
| Account deletion (D-45) | Complete and safe before public launch; no active images or reachable files after the owner is gone | Not implemented (task 20.10). Deleting an auth user cascades the pins away but leaves images `active` with `uploader_id` null and files in Storage |
| Username reuse (D-46) | Allowed after account deletion; ids unique; nothing inherited | Consistent with the implementation (no username reservation) |
| Local test debris (D-47) | Left untouched; tests clean up after themselves | Orphaned image, queue and registry rows exist in local databases only |

Preliminary periods (30 days, 90 days, 12 months) are reviewed in the GDPR review (task 28). Open cases and unresolved technical problems are never purged automatically.

## Pin Popup (D-48)

Requirement 31. The popup is split into one logic layer and plain presentational views so the Beautifier can restyle it without touching functions. PBT does not apply (UI rendering); tests are component tests (task 26.10 style) with a mocked Supabase client.

**Module layout, `src/pins/popup/`:**

| File | Role |
|---|---|
| `usePinPopupData(pinId)` (or `PinPopupController`) | Loads pin fields, owner info, owner design, species, images, notes and permissions; exposes actions `deletePin`, `toggleVisibility`, `openSpecies`, `back`. Owner-only fields and controls are exposed only when the permission check passes. |
| `PinPopupView` | Layout only; composes the sub-views below from plain props. |
| `PopupHeader`, `PinSlot3D`, `PinInfo`, `PinNotes`, `GalleryStrip`, `FishRow`, `SpeciesView` | Presentational sub-views (header with X, favourite count, pencil; animated pin; name, description, permit, creator; owner note; images; fish cards; species page with back button). |
| `pinPopup.css` | All proportions, colours, typography, animations and buttons through CSS custom properties (design tokens). |
| `README.md` | Presentation files, logic files, dependencies a redesign must respect, and integration points for controls not yet working. |

**Reuse:** `renderPreview` of the PinPreview renderer for the animated pin; `FishCard`, `SpeciesDetail` and `useSpeciesNavigation` for the fish section; `PinImagesProvider` and `PhotoViewer` for the gallery and larger view; `PinVisibilityControl` for visibility; the OwnDesign context for the owner's design; `get_pin_owner_info` for the creator name and design; `delete_own_pin(uuid)` for deletion after a confirmation dialog (D-41).

**Rules:** one panel instance is opened by the map, profile and favourite-list views through the same `pinId` entry point. Views never call Supabase directly. Controls without a working action are not rendered. Preview (hover or first tap) and popup are separate states; tap outside closes the preview, X closes the popup. Traceability: Requirement 31 maps to this section.

## Baseline Extensions and Changes

`architecture-baseline.md` stays unchanged as the original approved baseline (D-38) and is not edited. This table records every deviation. X1 to X14 were proposed in the first design and approved by the owner in design review round 3 with the changes noted; X15 onward were approved in the final design review round (D-34 to D-38) or recorded as stated.

| # | What | Why (requirement / decision) | Status |
|---|---|---|---|
| X1 | Table `user_notifications`, helper `private.notify`, RPCs `list_my_notifications`, `mark_notification_read`, cron `purge-read-notifications`. Changed in review: column `pin_name_snapshot` (at most 80 characters, only for `pin_removed`/`favorite_copy_removed`, null gives generic text, plain-text rendering) | D-11, D-13 to D-16, D-18; Requirement 30; PV-7 | Approved (round 3, with change) |
| X2 | Table `moderation_batch_groups`, RPC `admin_finalize_bulk_privatization`, hidden notification accumulation until finalised, cron `finalize-stale-bulk-groups` (24 h) | D-15; Requirement 30.8, 30.13; PV-8 | Approved (round 3) |
| X3 | `user_settings.background_theme` values `lake` and `deep_sea` | D-7; Requirement 5.4 | Approved (round 3) |
| X4 | `profiles.avatar_path` removed | D-9, D-24; PV-6; Requirement 4.11 | Approved (round 3) |
| X5 | Table `guest_report_tickets`, Edge Function `submit-guest-report`, service RPC `issue_guest_report_ticket`, guest branch of `submit_report` consumes a ticket, limits 5/hour and 20/24 h, salted HMAC, rows purged after 24 h. Changed in review: Turnstile verified server-side, single use atomic, ticket expiry 10 minutes, no new error code | D-22; PV-5; Requirement 23.3 to 23.15 | Approved (round 3, with change); ticket expiry 10 minutes approved (D-35) |
| X6 | `submit_report` returns a receipt `(report_id, received_at)` | D-10; Requirement 23.9 | Approved (round 3) |
| X7 | Species seed migration with provenance and licence in a separate file next to it, no new columns | D-8, D-26; Requirement 12.9 to 12.12 | Approved (round 3) |
| X8 | Restricted-zone table may be empty; documentation disclaimer; exact publication-form notice text | D-6, D-20; Requirement 10.8, 10.9, 10.12 | Approved (round 3, with exact text) |
| X9 | No email-change function; whether Auth can also block direct API calls is verified in step A; no solution pre-decided; owner decision needed if it cannot | D-12, D-23; PV-9; Requirement 3.9, 3.11, 3.12 | Approved (round 3, with change); verification open |
| X10 | One `supabase/migrations/` folder for local and cloud | D-1; Requirement 1.6 | Approved (round 3) |
| X11 | Extra error codes `batch_group_finalized`, `invalid_ticket`, `username_taken`, `username_change_too_soon`, `invalid_username` | Requirement 2.13 with flows not enumerated in Baseline 5.1 | Approved (round 3) |
| X12 | Service-role worker RPCs and table `storage_alerts`; admin overview RPCs `admin_list_storage_alerts`, `admin_mark_storage_alert_reviewed`; derived statuses; `resolved_at` set only by the system | D-19; Requirement 20.13 to 20.19; PV-12 | Approved (round 3, with change); resolved semantics approved (D-37) |
| X13 | Profile read: design readable for every Visitable_Profile, not only users with public pins. Changed in review: no `public_profiles` view; RPCs `get_public_profile`, `get_profile_favorite_total`, `list_profile_pins`, `get_pin_owner_info`; no table privileges for others on `profiles`, `user_settings`, `user_pin_designs`; `pins` column grant without `owner_id` and `pin_design_snapshot` | D-17; Requirement 4.7 to 4.10, 8.9 to 8.12 | Approved (round 3, with change); RPC mechanism approved (D-34) |
| X14 | Map-zone filter flags on by default for logged-in users, combinable, not persisted | D-25; Requirement 26.8, 26.9, 5.7 | Approved (round 3) |
| X15 | Profile lookups by exact username only; username existence is confirmable by direct link; no special rate limit in v1 | D-17, D-34; Requirement 4.9, 4.12 | Approved (D-34) |
| X16 | Map-zone method not locked: three candidates and spike Z1 in `spikes/map-zones/` with step order Z1 before G; `get_map_zones` working name | D-27, D-28, D-36; Requirement 26.15, 28.16 to 28.26; PV-11 | Approved (D-27, D-36); method open until Z1 |
| X17 | Pins and zone requests only in Flat_Map_Mode (`zoom >= PROJECTION_TRANSITION_END`), module `src/pins/layer/flatMapMode.ts`, `PinRenderer.setEnabled`, S1 scenario change (hide/show correctness, no back-of-globe check) | D-28, D-33; Requirement 26.17, 27.6 to 27.10, 27.15; PV-10 | Approved (D-33): pins from zoom 7, detection by the existing constant |
| X18 | Storage-alert admin overview built late (step L) after the pin system and before public launch | D-19; Requirement 20.19 | Approved (D-19) |
| X19 | Guest ticket expiry 10 minutes; ticket purge job every 15 minutes | D-22, D-35; Requirement 23.4, 23.14 | Approved (D-35) |
| X20 | Future review of the globe-to-flat transition implementation recorded as outside this spec, belongs to `world-map-foundation`, changes nothing now | D-32 | Recorded |
| X21 | Client-side downscaling replaces server downscaling (Baseline 6.4 resized on the server): the Web_Client decodes, orients and scales to at most 2048 px, including HEIC in the browser; `process-upload` rejects longest side above 2048 px (`image_too_large`, FK014) and corrupt files (`image_invalid`, FK015) and no longer scales. E0 library versions (spike `spikes/image-processing/REPORT.md`): jSquash jpeg 1.6.0, png 3.1.1, webp 1.5.0, resize 2.1.1; libheif-js 1.23.5 (LGPL-3.0, noted for the pre-launch legal/GDPR review). In production `process-upload` loads codecs lazily and bundles and pins the WASM | D-39 (E0 review); Requirement 17.5, 17.15 to 17.22; PV-1, PV-14 | Approved (D-39) |
| X22 | Processing lease shortened from 10 to 3 minutes; new service-role RPC `release_image_processing(image_id, token)`; `claim_image_processing` returns `claimed`, `processing_in_progress`, `already_active` or a failed result; `fail_image` only for permanent errors; at most one automatic client retry (see "Processing Lease and Retry") | D-40; Requirement 17.23 to 17.28; PV-14 | Approved (D-40) |
| X23 | Delete Permanently: delete_own_pin removes an original pin's images everywhere; the opt-in parameter p_delete_images_everywhere is dropped | D-41; Requirements 9.14, 16.9, 19.14 | Decided, implementation pending (task 30.1) |
| X24 | private.can_read_image also requires the image's original pin to be readable by the caller; private originals hide images from copies | D-42; Requirements 14.15, 16.10, 21.9 | Decided, implementation pending (task 30.2) |
| X25 | Tombstones: uploader_id cleared on retirement; image-row purge after 30 days with a narrow exception in images_forward_only; pin_registry reduced to a minimal tombstone and purged without dependencies | D-43; Requirements 16.12, 19.15 to 19.17, 22.14 | Decided, implementation pending (tasks 30.3, 30.7, 30.8) |
| X26 | Retention jobs: completed deletion jobs 30 days, resolved storage alerts 90 days, closed reports 90 days, moderation logs 12 months; no user ids in storage_alerts.detail | D-44; Requirements 23.16, 24.13 | Preliminary, GDPR review in task 28 (tasks 30.4, 30.9, 30.10) |
| X27 | Complete account deletion required before public launch; safety-net job for active images without slots | D-45; Requirements 22.12, 22.13 | Decided, implementation pending (tasks 20.10, 30.5, 30.6) |
| X28 | Username reuse after account deletion | D-46; Requirement 4.13 | Decided |

## Decisions Recorded and Open Items

### Owner design-review decisions R1 to R14 (decided)

| # | Decision |
|---|---|
| R1 | Extensions X1 to X14 approved as a Baseline extension, with the changes listed in the table above. |
| R2 | Notifications store a short pin-name snapshot (at most 80 characters) for pin removals only; plain-text rendering; generic text when no name is available. |
| R3 | Bulk notifications stay hidden until finalisation; groups idle for 24 hours auto-finalise; rolled-back batches are never counted. |
| R4 | Guest reports: Turnstile server-side, single-use tickets, 5 per hour and 20 per rolling 24 hours per IP hash, rows deleted after 24 hours, logged-in users not IP-limited. |
| R5 | `avatar_path` removed from the planned schema. |
| R6 | The exact publication-form notice of Requirement 10.12 is shown. |
| R7 | "Flötet" has `gapAbove = 0` on all shapes. |
| R8 | Email change must also be blocked for direct Auth API calls; verified in step A; no solution pre-decided; owner decision if impossible. |
| R9 | All permitted categories on by default for logged-in users, combinable, not persisted. |
| R10 | Species provenance and licences in a separate seed file, not new columns. |
| R11 | Map-zone algorithm not locked; Z1 compares three candidates and the owner decides. |
| R12 | PV-1 to PV-4 stay open; any resulting change is reported before it is made. |
| R13 | S1 compares custom layer and overlay; real 3D first choice; icons only with approval; Three.js installed only with explicit permission. |
| R14 | GDPR review is a separate documented task before public launch. |

### Design review items N1 to N7 (all decided)

| # | Item | Recommendation |
|---|---|---|
| N1 | **Profile access mechanism.** DECIDED (D-34): narrow server functions (RPCs) instead of publicly readable database views; protection against account enumeration through list functions and direct access to private tables stays; no special rate limit on individual profile lookups in v1 (guessing a username can confirm it exists, accepted because usernames are public). | Decided, no action. |
| N2 | **Pins from which zoom.** DECIDED (D-33, map review round): pins may be shown from zoom 7, when the map is fully flat (`PROJECTION_TRANSITION_END`, now 7 after the map review moved the transition from 9 to 11 to 5 to 7), and are hidden below 7. This replaces the earlier proposal of zoom 11. | Decided, no action. |
| N3 | **Transition-detection approach.** DECIDED (D-33): threshold on `map.getZoom()` using the existing constant `PROJECTION_TRANSITION_END`, with no separate magic number. | Decided. Spike S1 still verifies that the rendered projection is fully mercator at zoom 7 with no frame lag; projection data from custom layers may refine, not replace, the threshold. |
| N4 | **Guest ticket expiry.** DECIDED (D-35): guest report tickets are valid for 10 minutes and single-use. | Decided, no action. |
| N5 | **Z1 data sizes and metrics.** DECIDED (D-36): 1,000, 10,000 and 100,000 synthetic pins; a 1,000,000-pin test may be run if motivated to examine database scalability; zoom levels 7, 9, 11, 14, 16, 18 and fast zoom 7 → 18 → 7. The eight metrics of Requirement 28.21 stand; the 300 ms and 100 kB scalability markers are technical test thresholds. | Decided, no action. |
| N6 | **Storage-alert "resolved" semantics.** DECIDED (D-37): only the system's verified process sets `resolved_at`; an Admin may mark an alert as reviewed only. | Decided, no action. |
| N7 | **Baseline file.** DECIDED (D-38): `architecture-baseline.md` stays unchanged as the original approved baseline; `requirements.md` and `design.md` record all deviations and extensions. | Decided, no action. |

## Open Verification Items Carried Forward

PV-1 (HEIC), PV-2 (`amr` claim), PV-3 (signed upload URL lifetime), PV-4 (MapLibre v6 projection data) and PV-9 (email-change blocking) stay open and are resolved in E0, F-verification, S1 and step A respectively. PV-10 verification items are listed under "Globe Mode and Pin Visibility"; PV-11 closes with the owner's decision after Z1. If any result requires a change to an architecture or product requirement, it is reported to the owner before any change is made (D-29, Requirement 28.15).
