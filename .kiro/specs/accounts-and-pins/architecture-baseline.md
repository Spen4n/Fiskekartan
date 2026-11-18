# Accounts and Pins — Approved Architecture Baseline

**Status:** Approved by the project owner after several review rounds (Checkpoint 3 planning).
**Purpose:** Single source of truth for `requirements.md`, `design.md` and `tasks.md` of the `accounts-and-pins` spec.
Spec documents MUST be derived from this baseline. Do not introduce new technical solutions, tables, services or product rules that are not listed here. Anything not covered here must be raised as an open question, not invented.
**Not approved yet:** installations, database migrations and implementation. Each needs separate approval.

---

## 1. Scope and priorities

Development priority (fixed):
1. Local Supabase environment, PostgreSQL schema and security structure.
2. Authentication, profiles and user settings.
3. Pin system: normal pins, fish species, favourites, images, permissions, moderation.
4. Pin Creator v1 (mandatory in the first version), developed in parallel where dependencies allow, with an isolated 3D performance spike as technical input.
5. Remaining map controls (compass, zoom buttons, My Location). These stay in the existing `world-map-foundation` spec and task list and are NOT part of this spec.

Preserve: existing globe, globe-to-map transition, map styles (Skärgårdsrelief / archipelago theme), visual design and MapLibre GL JS architecture.

Out of scope / deferred: the 200 m water-proximity rule (deferred until after the MVP); map tilt for users in v1; advanced 3D editor and Blender/.glb models (data model must allow them later); temporary hiding of reported content during investigation.

## 2. Development environment

- Local Supabase via Docker Desktop and Supabase CLI: local PostgreSQL, Auth, Storage, Edge Functions, SQL migrations and database tests.
- Separate test data; must not affect future real users.
- A Supabase cloud project may be used later for publishing.
- No paid services. Supabase built-in image transformations (not in the free tier) are NOT used.
- Secrets (service role key, Turnstile secret) only in Edge Functions / local `.env`; never in the frontend or Git.

## 3. Product rules (fixed)

### 3.1 Normal pins
- Required on creation: position (latitude, longitude), place name, permit status (`yes` / `no` / `unknown`).
- Optional: permit information, description, fish species, images, private note.
- Visibility `private` or `public`; default comes from the user's setting `default_pin_visibility`, which itself defaults to `private`.
- Owner can edit, move, delete and change visibility.
- Placement by map click or by an explicit user GPS request. No background location tracking.
- Publication is blocked inside documented restricted areas (see 3.12). Private pins are not blocked by restricted areas.
- Public pins link to the creator's public profile.

### 3.2 Favourites of other users' public pins (favourite copies)
- Favouriting another user's public pin creates an independent private snapshot row in `pins` with `pin_type = 'favorite'`.
- Favourite copies are permanently private, can never be published or converted into normal pins.
- Copied at favourite time: place name, coordinates, description, permit status and info, fish species, references to the original's active images, and a frozen snapshot of the ORIGINAL CREATOR's 3D pin design.
- The copy owner may edit: place name, coordinates, description, fish species, permit status/info, private note, and the image gallery (add own uploads, remove references). Changes never affect the original.
- One active favourite copy per user per original pin.
- Removing a favourite copy requires confirmation in the UI.
- Changes to the original do not affect copies.

### 3.3 Favouriting own pins (self-favourite)
- A user can mark their own public or private normal pins as favourites.
- No copy is created; the existing pin gets `is_favorite = true`.
- Shown under "My favourites"; the pin stays fully editable.
- Does not affect public popularity and does not consume the favourite-copy quota.
- The mark can be removed without deleting the pin.

### 3.4 Deletion and moderation outcomes for favourite copies
| Event | Favourite copies |
|---|---|
| Original edited | Unchanged |
| Original made private | Kept, including images |
| Original voluntarily deleted | Kept, including images |
| Admin removes the whole original for a serious violation | All copies of that original are deleted |
| Admin removes a disallowed image | Image removed everywhere, including copies |
| Uploader chooses "Delete image everywhere" | Image removed everywhere, including copies |
| Uploader deletes their account | All images uploaded by that user removed everywhere; other users' copies keep their remaining place data |

### 3.5 Fish species
- Central species register only; users cannot create species. Selection by autocomplete (e.g. "abb" suggests "Abborre").
- Missing species may be mentioned in the description but are not structured species and do not count in geographic aggregations.
- Species relations are copied to favourite copies.
- Search aliases and language support via an alias table; keep v1 simple.
- At most 15 species per pin.

### 3.6 Images
| Property | Requirement |
|---|---|
| Max images per pin (including favourite copies; inherited references + own uploads together) | 7 |
| Accepted upload formats | JPEG, PNG, WebP, HEIC |
| Max upload size | 10 MB |
| Stored format | WebP |
| Max longest side | 2048 px |
| EXIF/GPS metadata | Removed on the server before anyone else can access the image |
- No unnecessary physical duplication of files; several pins may reference the same file.
- Copy owners may upload own images to their copy and remove any image reference from their own copy (local reference only).
- Only the original uploader may "Delete image everywhere" for their own photos (requires confirmation, server-verified).
- Admin can delete disallowed images everywhere.
- Ordinary pin deletion only removes that pin's references; files stay while valid references remain.
- Private image content must never become public through storage permissions.
- When deleting a pin, the UI must explain that photos saved in other users' favourites remain, and offer "Delete these photos everywhere".

### 3.7 Accounts and profiles
- Supabase Auth: email + password, email verification, password reset.
- Username chosen at registration together with email and password: 3–20 characters, only `A–Z a–z 0–9 _`, unique case-insensitively, reserved when the account is created.
- Email verification required before account features can be used.
- Username change at most once per 30 days.
- Email addresses are never public.
- Profile shows: personal 3D pin, public pins, and the current total number of active favourites of the user's public pins (current value, not historical).
- Account deletion = the user wants all their own content deleted: account, profile, settings, own pins and own favourite copies, and all photos the user uploaded (also where referenced by other users' copies), via the common total-image-removal mechanism. Necessary moderation history is kept with data minimisation.
- Account deletion requires a fresh password verification within about the last 5 minutes, enforced server-side.

### 3.8 User settings
- `default_pin_visibility` default `private`.
- `map_style`: `original` (display "Fiskekartan Original", code theme `archipelago`) or `classic` (display "Classic", code theme `base`). Default `original`.
- `background_theme`: default `lake`; background themes (e.g. Lake, Coral Reef) are separate from map styles.
- Map category filters (public / own private / favourites) are not persisted between visits.

### 3.9 Private notes
- At most one private note per pin; only the pin owner can read and edit it, also on public pins. Favourite copies can have their own notes. Deleted with the pin.

### 3.10 Creation quotas (rolling windows, server-side)
| Event | 24 h | 7 days |
|---|---|---|
| Publish (create public pin, or private → public) | 10 | 40 |
| Create private normal pin | 30 | none |
| Create favourite copy | 30 | none |
- Editing consumes no quota; deleting does not restore quota; private and favourite quotas are separate; concurrent requests must not bypass limits. Self-favourite consumes no quota.

### 3.11 Popularity and map zones
- Popularity = active unique favourite copies of public original pins. Self-favourites do not count.
- Flame levels: 0–4 none; 5–24 small orange; 25–99 stronger orange; 100+ blue.
- Map overview uses dynamic geographic zones; at most about 20 visible pins/representatives at once (20 is the upper limit for v1 3D rendering).
- Default mode includes all pins the user may see; the most popular public pins are prioritised. Private pins and favourite copies have popularity 0 for ranking. Ties broken by a simple deterministic order. No extra spreading or recency algorithm.
- Filters may show own private pins and/or favourites (favourite copies and self-favourited pins).
- Zooming in makes zones smaller.
- Only public normal (original) pins contribute to public species aggregations and popularity. Favourite copies are never treated as public fishing spots.
- Not traditional distance-based clustering.

### 3.12 Restricted areas
- New public pins and publishing of private pins are blocked inside verified restricted areas. Moving a public pin into such an area is blocked.
- Existing public pins inside a newly added area are not changed automatically. Admins review area-by-area and may bulk-privatise selected pins in one logged administrative action. Favourite copies are kept when an original is made private.
- Geographic boundaries must come from verified, documented sources; none are invented.

### 3.13 Reports and moderation
- Ordinary reports require login. Guests may report suspected illegal content and privacy problems.
- Guest reports protected by Cloudflare Turnstile and a reasonable IP-based rate limit that does not block legitimate users on shared networks.
- Manual review; no automatic hiding or deletion due to reports; no temporary hiding in v1.
- Admin can dismiss a report or decide removal. Decisions are logged and auditable; logs survive deletion of the content.
- Guest contact address is deleted 30 days after the case is closed; moderation history may be kept without it.
- Privacy deletion requests can also come from people who are not the uploader; handled through the same report flow.

### 3.14 Administrators
- Single role `admin`. Initially one account, granted manually through a protected administrative process (SQL/migration by the project owner); more admins possible later.
- No user can grant admin rights to anyone. Moderation requires verified identity, server/database permission checks and MFA (TOTP, AAL2).

### 3.15 Pin Creator v1 (mandatory)
- Nine shapes: sphere, cube, cone, cylinder, pyramid, torus, capsule, octahedron, heart.
- 48 predefined colours (palette v1 below); one colour per shape.
- 1–3 shapes per design; sizes Small, Medium, Large.
- Individual rotation around X and Y in 15° steps; no user-controlled Z rotation.
- All shape centre points always on a common vertical Y axis; automatic vertical positioning; no free sideways movement.
- Changeable stacking order; small gaps allowed.
- Rotatable 3D preview.
- Personal design shown on the map and in the profile.
- Changing the personal design updates all of the user's normal pins (existing and future).
- Favourite copies keep a frozen copy of the original creator's design.
- Private normal pins use the same design with a small floating padlock.
- Every new account gets a default pin automatically.
- Data model versioned and extensible (future advanced designs / .glb), but no advanced editor now.

Palette v1 (index 0–47 is the order below; once released, indices never change meaning; future palettes get new version numbers):
```
#FFFFFF #F5F0E6 #D6D3D1 #A1A1AA #71717A #3F3F46 #18181B #0A0A0A
#7F1D1D #DC2626 #F87171 #FB7185 #E11D48 #EA580C #FB923C #FACC15
#78350F #92400E #B45309 #D97706 #F59E0B #D6A77A #C4B5A5 #A3A36B
#14532D #166534 #15803D #22C55E #84CC16 #BEF264 #86EFAC #6EE7B7
#134E4A #0D9488 #2DD4BF #06B6D4 #0284C7 #2563EB #1E40AF #93C5FD
#4C1D95 #6D28D9 #8B5CF6 #C4B5FD #A21CAF #D946EF #F472B6 #FBCFE8
```

Default pin v1 "Flötet" (the float), bottom to top:
1. Cone, size M, colour index 0 (#FFFFFF), rotX 180, rotY 0 (tip pointing down).
2. Sphere, size M, colour index 9 (#DC2626), rotation 0/0.
3. Cylinder, size S, colour index 15 (#FACC15), rotation 0/0.
Future default changes affect only new accounts, never existing designs or frozen copies.

### 3.16 3D pins on the map
- Real 3D pins on the map are the first choice. Pre-rendered icons are a fallback that may only be introduced with the owner's approval.
- Map tilt is disabled for users in v1 (may be tested 0–60° only in the isolated spike).

## 4. Database schema (approved)

Conventions: `text` + `CHECK` instead of enums; UUID primary keys unless noted; PostGIS for geography; timestamps `timestamptz`.

### 4.1 Identity and pins
- `pin_registry(pin_id uuid PK, pin_kind text CHECK IN ('normal','favorite'), owner_id uuid → auth.users ON DELETE SET NULL, created_at, deleted_at, admin_removed_at, favorite_count int NOT NULL DEFAULT 0 CHECK >= 0)`. One row for EVERY pin (normal and favourite). Never deleted; holds no content. Keeps the identity of an original after voluntary deletion so later moderation can still find its favourite copies, and lets `images.uploaded_to_pin_id` survive pin deletion.
- `pins(pin_id uuid PK → pin_registry, owner_id uuid NOT NULL → auth.users ON DELETE CASCADE, pin_type text CHECK IN ('normal','favorite'), original_pin_id uuid → pin_registry, visibility text NOT NULL DEFAULT 'private' CHECK IN ('private','public'), is_favorite boolean NOT NULL DEFAULT false, name text NOT NULL CHECK length(btrim) 1–80, latitude double precision CHECK −90..90, longitude double precision CHECK −180..180, location geography(Point,4326) GENERATED STORED, permit_required text CHECK IN ('yes','no','unknown'), permit_info text ≤ 500, description text ≤ 2000, pin_design_snapshot jsonb, created_at, updated_at)`.
  - `CHECK ((pin_type='normal' AND original_pin_id IS NULL AND pin_design_snapshot IS NULL) OR (pin_type='favorite' AND original_pin_id IS NOT NULL AND pin_design_snapshot IS NOT NULL AND visibility='private'))`.
  - `CHECK (pin_type='normal' OR is_favorite=false)`.
  - Partial unique index `(owner_id, original_pin_id) WHERE pin_type='favorite'`.
  - GiST index on `location`.
- `pin_private_notes(pin_id PK → pins ON DELETE CASCADE, note text NOT NULL ≤ 5000, updated_at)`.

### 4.2 Species
- `species(species_id integer identity PK, slug text UNIQUE, scientific_name text UNIQUE, name_sv, name_en, status text CHECK IN ('draft','approved'))`.
- `species_aliases(species_id → species ON DELETE CASCADE, lang text CHECK '^[a-z]{2}$', alias text, alias_norm text GENERATED (lower, unaccented), PK(species_id, lang, alias))`; all official names are also stored as aliases; autocomplete = prefix search on `alias_norm`.
- `pin_species(pin_id → pins ON DELETE CASCADE, species_id → species, sort_order smallint 0–14, PK(pin_id, species_id), UNIQUE(pin_id, sort_order) DEFERRABLE INITIALLY DEFERRED)`.

### 4.3 Images
- `images(image_id uuid PK, uploader_id → auth.users ON DELETE SET NULL, uploaded_to_pin_id → pin_registry, raw_path text, storage_path text UNIQUE, status text CHECK IN ('pending','active','unreferenced','failed','blocked','deleted'), blocked_reason text CHECK IN ('uploader','admin','privacy_request','account_deleted'), blocked_at, processing_token uuid, processing_lease_until timestamptz, upload_window_ends_at timestamptz NOT NULL, created_at)`.
  - `CHECK (status <> 'active' OR storage_path IS NOT NULL)`; `CHECK (status <> 'blocked' OR (blocked_reason IS NOT NULL AND blocked_at IS NOT NULL))`.
  - Fixed paths: raw `uploads-raw/{uploader_id}/{image_id}`; processed `pin-images/{image_id}/{processing_token}.webp` (a new path per processing attempt).
  - Rows are never hard-deleted (tombstone status `deleted`).
- Lifecycle (forward only, enforced by trigger): `pending → active | failed | blocked`; `active → unreferenced | blocked`; `failed | unreferenced | blocked → deleted`.
- `pin_images` = the pin's seven image slots:
  `pin_images(pin_id → pins ON DELETE CASCADE, image_id → images ON DELETE CASCADE, sort_order smallint CHECK 0–6, slot_state text CHECK IN ('reserved','active'), created_at, PK(pin_id, image_id), UNIQUE(pin_id, sort_order) DEFERRABLE INITIALLY DEFERRED)`.
  - The unique index enforces the 7-image limit for reservations, inherited references and own uploads together, under concurrency.
  - Trigger rule: `reserved` only if image status `pending`, `images.uploaded_to_pin_id = pin_id`, uploader owns the pin, created in the same transaction as the image. `active` only if image status `active`. Transition only `reserved → active`, only by `activate_image`.
- `storage_deletion_queue(job_id bigint identity PK, image_id → images, job_type text CHECK IN ('raw_cleanup','image_purge','artifact_cleanup'), object_path text, reason text CHECK IN ('sanitized','unreferenced','uploader','admin','privacy_request','account_deleted','processing_failed','orphan'), enqueued_at, attempts int DEFAULT 0, next_attempt_at, locked_until, last_error, final_pass_after timestamptz NOT NULL DEFAULT now(), done_at)`.
  - `CHECK ((job_type='artifact_cleanup') = (object_path IS NOT NULL))`.
  - Unique open job: `(image_id, job_type) WHERE done_at IS NULL AND job_type <> 'artifact_cleanup'`; `(job_type, object_path) WHERE done_at IS NULL AND job_type = 'artifact_cleanup'`.

### 4.4 Accounts, settings, designs
- `profiles(user_id PK → auth.users ON DELETE CASCADE, username text CHECK '^[A-Za-z0-9_]{3,20}$', avatar_path, created_at, username_changed_at, deletion_requested_at)`; unique index on `lower(username)`.
- `user_settings(user_id PK → auth.users ON DELETE CASCADE, default_pin_visibility DEFAULT 'private', map_style DEFAULT 'original' CHECK IN ('original','classic'), background_theme DEFAULT 'lake' CHECK ...)`.
- `user_pin_designs(user_id PK → auth.users ON DELETE CASCADE, design_data jsonb NOT NULL CHECK (is_valid_pin_design(design_data)), created_at, updated_at)`.
- `pin_design_defaults(default_version int PK, design_data jsonb NOT NULL CHECK (is_valid_pin_design), is_active boolean)` with at most one active row; v1 = "Flötet". A sign-up trigger creates `profiles`, `user_settings` and COPIES the active default into `user_pin_designs`.

### 4.5 Quotas, restricted areas, moderation, admins
- `pin_activity_log(event_id bigint identity PK, user_id → auth.users ON DELETE CASCADE, event_type text CHECK IN ('publish','create_private','create_favorite'), created_at)`; index `(user_id, event_type, created_at)`; rows older than 30 days purged by `pg_cron`.
- `restricted_zones(zone_id uuid PK, name, area geography(MultiPolygon,4326), rule text CHECK IN ('no_publication'), source_url text NOT NULL, source_note, valid_from, valid_to, created_at)`; loaded by admins via migration only.
- `reports(report_id uuid PK, reporter_id → auth.users ON DELETE SET NULL, pin_id → pin_registry, image_id → images ON DELETE SET NULL, reason text CHECK IN ('illegal','privacy','spam','inaccurate','inappropriate','other'), description ≤ 1000, contact_email text, status text CHECK IN ('open','dismissed','actioned'), created_at, resolved_at)`; `CHECK (reporter_id IS NOT NULL OR reason IN ('illegal','privacy'))`; `CHECK (reporter_id IS NOT NULL OR contact_email IS NOT NULL)`; `CHECK (pin_id IS NOT NULL OR image_id IS NOT NULL)`.
- `moderation_actions(action_id uuid PK, report_id → reports ON DELETE SET NULL, admin_id → auth.users ON DELETE SET NULL, target_type text CHECK IN ('pin','image','report','restricted_zone'), target_id uuid NOT NULL (no FK, survives content deletion), target_snapshot jsonb (minimal), action_type text CHECK IN ('dismiss','remove_pin','remove_image','bulk_privatize'), reason text NOT NULL, created_at)`; never updated or deleted.
- `moderation_action_items(action_id → moderation_actions, pin_id uuid, previous_visibility text, PK(action_id, pin_id))`.
- `admin_users(user_id PK → auth.users ON DELETE CASCADE, granted_at, granted_by text NOT NULL, note)`; no API write path.

### 4.6 Relationships (summary)
auth.users 1–1 profiles, user_settings, user_pin_designs; auth.users 1–n pins; pin_registry 1–0..1 pins (identity) and 1–n pins (originals of favourite copies via original_pin_id); pins 1–0..1 pin_private_notes; pins n–m species via pin_species; species 1–n species_aliases; pins n–m images via pin_images; pin_registry 1–n images (uploaded_to_pin_id); pin_registry/images 1–n reports; reports 1–n moderation_actions; moderation_actions 1–n moderation_action_items; auth.users 1–0..1 admin_users.

### 4.7 Normalisation decisions
- Favourite copies share `pins` with normal pins so map, editing, species, notes and gallery logic exists once; differences are enforced by CHECK constraints and column privileges.
- `pin_registry` separates durable identity from content (moderation after voluntary deletion without retaining content).
- `images` (one row per physical file) is separate from `pin_images` (references/slots) to enable sharing, reference counting and one-step removal everywhere.
- `pin_registry.favorite_count` is a deliberate trigger-maintained denormalisation for map performance, verified against the real count by tests.

## 5. Security architecture (approved)

### 5.1 Function security checklist (every security-critical function)
1. Identity: `v_uid := auth.uid()`; reject when null. No function accepts a user id parameter for the acting user.
2. Explicit ownership/permission checks (SECURITY DEFINER functions run as `postgres` and bypass RLS).
3. `SECURITY DEFINER SET search_path = ''` with fully qualified names.
4. Internal helpers in a non-exposed `private` schema (`private.retire_image`, `private.assert_admin`, `private.can_read_image`, `private.can_read_pin`, `private.prepare_account_deletion`, `private.reconcile_storage`).
5. `REVOKE EXECUTE ... FROM PUBLIC, anon, authenticated` and default privileges revoked; explicit allow-list grants (anon: `search_species`, `get_map_zones`, `submit_report`; authenticated: pin/favourite/image/profile functions; service_role only: `claim_image_processing`, `activate_image`, `fail_image`; admin functions callable by authenticated but guarded by `assert_admin`).
6. `private.assert_admin()` requires a row in `admin_users` AND `auth.jwt()->>'aal' = 'aal2'`.
7. Revoke Supabase default table privileges for anon/authenticated; grant back only what is needed (e.g. SELECT on pins; UPDATE on content columns only).
8. Stable error codes (`quota_exceeded`, `not_owner`, `restricted_area`, `image_unavailable`, `image_limit_reached`, `own_pin_use_toggle`, `reauthentication_required`, `processing_in_progress`), no internal details.
9. Service role key only in Edge Functions.

### 5.2 RLS matrix (summary)
| Table | Read | Create | Update | Delete |
|---|---|---|---|---|
| pins | anyone: public normal pins; owner: own rows | RPC only | owner, content columns only (also for favourite copies); visibility only via `set_pin_visibility`; `is_favorite` via `toggle_own_favorite` | owner via RPC |
| pin_registry | no direct read (counts via view/RPC) | trigger | trigger/admin RPC | never |
| pin_private_notes | pin owner only | owner | owner | owner + cascade |
| pin_species | if the pin is readable | owner | owner | owner |
| species, species_aliases | anyone (approved only) | migrations only | – | – |
| images | via readable active slots | RPC only | – | admin RPC / queue only |
| pin_images | if pin readable AND slot active AND image active (owner also sees own reserved slots as "processing") | RPC only | owner (sort_order) | owner (local reference) |
| profiles | anyone: username, avatar | sign-up trigger | `change_username` RPC; avatar_path | cascade |
| user_settings, user_pin_designs | owner (public designs via a view for users with public pins) | trigger | owner | cascade |
| pin_activity_log | none | inside RPC | – | cron purge |
| restricted_zones | anyone | migrations | – | – |
| reports | admin via RPC | `submit_report` RPC | admin RPC | – |
| moderation_actions / items | admin | admin RPC | never | never |
| admin_users | none via API | none via API | – | – |
- Column privileges block updates of `owner_id`, `pin_type`, `original_pin_id`, `visibility`, `pin_design_snapshot`; a trigger blocks them as a second layer.

### 5.3 Restricted-area trigger
`BEFORE INSERT OR UPDATE` on `pins`: if `NEW.visibility = 'public'` and (INSERT, or `OLD.visibility <> 'public'`, or location changed) and the point intersects a currently valid `restricted_zones.area` → raise `restricted_area`. Applies to every write path.

### 5.4 Storage
- Buckets are private. `pin-images`: read via Storage policy calling `private.can_read_image(name)` (image active, at least one active slot on a pin the user may read; guests for public pins); writes only by service role. `uploads-raw`: no read policy for anon/authenticated; uploads only through signed upload URLs; bucket `file_size_limit = 10 MB` and `allowed_mime_types` JPEG/PNG/WebP/HEIC.
- Signed read URLs valid 10 minutes, fetched in batches; files uploaded with `Cache-Control: max-age=600`. Limitation (documented): issued URLs and cached copies may live up to about 10 minutes after blocking; browser caches and screenshots cannot be revoked.

## 6. Key flows (approved)

### 6.1 Quotas
All creation and publication go through RPC functions. In one transaction: `SELECT ... FROM profiles WHERE user_id = auth.uid() FOR UPDATE` (per-user row lock), count events in the rolling window, raise `quota_exceeded` if over, insert the log row and the pin. Publish events for both public creation and private→public.

### 6.2 Favourite copy — `favorite_pin(original_id)`
Transaction: per-user lock and favourite quota; reject own pins (`own_pin_use_toggle`); require the original to be `normal` and `public`; lock the original pin row `FOR SHARE`; create registry row and favourite row with copied fields and the creator's design snapshot; copy `pin_species`; copy only `active` slots of `active` images (keeping sort_order; reservations never copied), locking each image `FOR SHARE` and requiring status `active`; increment `favorite_count`; log. Unique index prevents duplicates. `delete_own_pin` locks the original `FOR UPDATE`, so favouriting and deleting the same original serialize.

### 6.3 Self-favourite — `toggle_own_favorite(pin_id)`
Requires `owner_id = auth.uid()` and `pin_type = 'normal'`; flips `is_favorite`; no quota, no counter change. "My favourites" = `pin_type='favorite' OR (pin_type='normal' AND is_favorite)` for the owner.

### 6.4 Upload pipeline
1. `request_upload(pin_id, content_type, byte_size)` (authenticated): verify ownership (normal pin or favourite copy), lock the pin row `FOR UPDATE`, validate type/size, pick the lowest free slot 0–6, create `images` (`pending`, `upload_window_ends_at = now() + signed-upload-URL lifetime + 5 min`) and a `reserved` slot; error `image_limit_reached` if full. Return a signed upload URL for `uploads-raw/{uid}/{image_id}`.
2. Client uploads; preview from the local file; nobody can read the raw file via the API.
3. Edge Function `process-upload(image_id)`: verify the user's JWT and uploader; `claim_image_processing(image_id)` (service role, transaction: `FOR UPDATE`, require `pending` and no valid lease, set new `processing_token` and `processing_lease_until = now() + 10 min`; else `processing_in_progress`); verify magic bytes; decode, apply EXIF orientation, resize to ≤ 2048 px, encode WebP without metadata; only write if ≥ 60 s of lease remain; write to `pin-images/{image_id}/{token}.webp` with `upsert: false`; then `activate_image(image_id, token)`.
4. `activate_image(image_id, token)` (service role, transaction): `FOR UPDATE`; require `pending`, matching token, unexpired lease and an existing reserved slot; set `active`, `storage_path`, `slot_state='active'`; enqueue `raw_cleanup`. Otherwise reject; the Edge Function deletes its own new file best-effort (the final pass / reconciliation catch failures). If the slot no longer exists → `failed` and `image_purge`.
5. `fail_image(image_id, token)` on processing failure: `failed`, remove reservation, enqueue `image_purge`.
6. Abandoned uploads: a `pg_cron` job marks images `pending` for more than 3 hours as `failed`, removes the reservation and enqueues `image_purge`.
- Guarantees: an activated file is never overwritten (status check, unique path per attempt, `upsert: false`, service-role-only writes); a processor cannot write after lease expiry (lease 10 min > Edge Function wall-clock limit); tokens are never reused and expired leases are never extended.

### 6.5 Common image retirement — `private.retire_image(image_id, reason)`
Runs in the caller's transaction:
1. `SELECT ... FROM images ... FOR UPDATE`.
2. Total removal (uploader "delete everywhere", admin, privacy request, account deletion): status `blocked` with reason; delete all `pin_images` rows.
3. Ordinary reference removal: count remaining slots under the lock; if zero → `unreferenced` (or `failed` if still `pending`).
4. If now `unreferenced`, `failed` or `blocked` → enqueue `image_purge` (`ON CONFLICT DO NOTHING`).
Every function that creates references locks the image `FOR SHARE` and requires `active` (plus the `pin_images` trigger); this conflicts with the `FOR UPDATE` above.

Entry points: `delete_own_pin` / `remove_image_from_pin` (ordinary), `delete_image_everywhere` (uploader only, `images.uploader_id = auth.uid()`), `admin_remove_image` (admin + MFA, logged), account deletion.

### 6.6 Deletion queue worker (scheduled Edge Function via `pg_cron` + `pg_net`)
- Claims jobs with `FOR UPDATE SKIP LOCKED`, lease `locked_until = now() + 5 min`; idempotent Storage deletes; retries with growing back-off; alert after 10 attempts.
- Final pass: jobs delete immediately but are only completed when `now() >= final_pass_after`, where `final_pass_after = greatest(now(), images.upload_window_ends_at, images.processing_lease_until)`; until then the job stays open and runs once more at `final_pass_after`.
- Preconditions, re-checked under lock before deleting:
| Job type | Allowed image status | Other conditions | Deletes | Afterwards |
|---|---|---|---|---|
| raw_cleanup | any except `pending` | – | only the raw file | `raw_path = NULL` |
| image_purge | `unreferenced`, `blocked`, `failed`, `deleted` | no `pin_images` rows at all | raw file + everything under `pin-images/{image_id}/` | status `deleted` |
| artifact_cleanup | any | path is exactly `{image_id}/{token}.webp` under `pin-images/` matching the job's image; path ≠ `images.storage_path`; token ≠ `processing_token` OR lease expired; image locked `FOR SHARE` during the check | exactly that one object | – |
- Otherwise the job is skipped/refused and an alert is logged; nothing is deleted.
- A completed job never blocks a later job (unique index only on open jobs).

### 6.7 Daily reconciliation — `private.reconcile_storage()` (`pg_cron`)
Reads `storage.objects`, maps objects to `image_id`, considers files older than 24 h:
| Image status | Found file | Action |
|---|---|---|
| active / pending | WebP that is not `storage_path` and not held by a valid lease | `artifact_cleanup` for that file |
| active | late raw file | `raw_cleanup` |
| failed / unreferenced / blocked / deleted | any | `image_purge` |
| unknown image_id | – | admin alert, no deletion |

### 6.8 Account deletion
1. Client re-authenticates with `signInWithPassword`; Edge Function `delete-account` verifies the JWT server-side and requires an `amr` entry with `method = 'password'` and a timestamp at most 300 s old, else `reauthentication_required`.
2. `private.prepare_account_deletion(uid)` in one transaction: set `deletion_requested_at`; `retire_image(..., 'account_deleted')` for all images with `uploader_id = uid`; delete the user's pins and favourite copies (cascade notes, species, slots; counters via triggers; registry `deleted_at`, `owner_id = NULL`); purge activity log; set `reporter_id`/`admin_id` to NULL.
3. `auth.admin.deleteUser(uid)`; profile, settings and design cascade.
4. Files deleted by the queue. If step 3 fails, a scheduled job retries for accounts with `deletion_requested_at`.

### 6.9 Admin bulk privatisation
- `admin_list_public_pins_in_zone(zone_id, after_pin_id, limit)` (pages of at most 500, GiST index).
- `admin_privatize_pins(zone_id, pin_ids uuid[], reason)`: `assert_admin`; at most 500 ids; lock pins `FOR UPDATE`; re-verify server-side which are public normal pins inside the zone (others skipped and reported); one `moderation_actions` row (`bulk_privatize`, target the zone) and one `moderation_action_items` row per pin with `previous_visibility`; set `visibility = 'private'`. Copies and counters untouched; owner quota not consumed; republishing inside the zone blocked by the trigger. Large areas: multiple batches sharing a `batch_group_id` in `target_snapshot`. No undo button in v1.

### 6.10 Admin pin removal — `admin_remove_pin(pin_id, report_id, reason)`
Admin + MFA; log; delete the original (if present) and all favourite copies via `original_pin_id`; retire images with `uploaded_to_pin_id` = the original (total removal); set `admin_removed_at`. Images uploaded by copy owners to their own copies become unreferenced when the copies are deleted and are cleaned normally.

### 6.11 Reports
`submit_report` RPC; guests only `illegal`/`privacy` with contact email, Turnstile verification and IP rate limit (Edge Function); contact email deleted 30 days after closing.

### 6.12 Map zones — `get_map_zones(bbox, zoom, filters)`
Zoom-dependent grid snapped to a global grid (stable while panning), about 20 cells per viewport; per cell the top pin by (popularity desc, pin_id asc); at most 20 representatives in total; public normal pins popularity = `favorite_count`; private pins and favourite copies popularity 0; filters for own private pins and favourites; species aggregation per zone from public normal pins only. Known accepted v1 effect: a favourite copy and its public original may both appear.

## 7. Pin design data model (approved)

```json
{
  "schemaVersion": 1,
  "paletteVersion": 1,
  "shapes": [
    { "shape": "cone", "color": 0, "size": "M", "rotX": 180, "rotY": 0, "gapAbove": 0 }
  ]
}
```
- `shapes` 1–3 items; array order = vertical order bottom to top.
- `shape` ∈ {sphere, cube, cone, cylinder, pyramid, torus, capsule, octahedron, heart}.
- `color` integer 0–47 (palette index); `size` ∈ {S, M, L}; `rotX`, `rotY` multiples of 15 in 0–345; `gapAbove` ∈ {0, 1, 2}.
- No position fields and no `rotZ`; unknown keys rejected.
- Validated by the same rules in TypeScript and in SQL (`is_valid_pin_design`), checked with shared fixtures.
- Palette v1 is a TypeScript constant (`src/pin-design/palettes/v1.ts`); a snapshot/checksum test fails if v1 changes. Released palettes are never modified.
- Vertical layout computed by the renderer: each shape's height from its bounding box after rotation, stacked bottom-up with `gapAbove`, bounding-box centre on the Y axis.
- Padlock (private) and flames (popularity) are rendering only, not stored.
- One shared renderer for the editor preview, the profile and the map.

## 8. Technical spikes (approved, run before dependent work)

### S1 — 20 real 3D pins (isolated in `spikes/3d-pins/`, not shipped, synthetic data)
- Three.js may be installed when S1 starts (approved for S1, Pin Creator and profiles).
- Compare A: MapLibre custom layer with Three.js in the shared WebGL context (risk: the v6 replacement for the removed `map.transform` must be verified) and B: separate Three.js canvas overlay positioned with `map.project()` (back-of-globe visibility check).
- At most 9 shared geometries and at most 48 materials; render only while the map moves or animates; padlock and flame placeholders included.
- Scenarios: idle, continuous panning, zoom 1 → 14 → 1 through the globe/flat transition, fast zoom reversals, tilt 0 → 60° (spike only), rotation, placement accuracy against `map.project()` within 1 px.
- Measurement: Chrome DevTools performance traces and an in-page FPS counter (mean and p95 frame time); mobile via 4× CPU throttling and on a real phone through `vite --host`.
- Targets: about 55–60 FPS mean on desktop, at least 30 FPS on mobile, no visible jumps, ≤ 1 px placement error. Report FPS, frame times, draw calls and memory for A and B with a recommendation. No switch to icons without approval.

### E0 — Image processing in Edge Functions (before step E)
- Verify server-side decoding/re-encoding of real JPEG, PNG, WebP and iPhone HEIC to WebP within local Supabase Edge Function limits (CPU, memory, bundle size).
- Verify assumptions: signed upload URL lifetime (~2 h), Edge Function wall-clock limit (~150 s, must be < 10 min lease), `upsert: false` prevents overwrites.
- If HEIC fails: report the problem and alternatives (e.g. client-side HEIC→JPEG conversion with mandatory server re-encoding); image requirements are not changed without approval.

### F-verification
- Verify the `amr` claim format in the local Supabase version before relying on it for account deletion.

## 9. Implementation order (approved)

| Step | Content | Depends on | Review |
|---|---|---|---|
| A | Docker Desktop, Supabase CLI (npm dev dependency), `supabase/` folder, local config, pgTAP test setup, `.env.example`, security meta-tests | separate installation approval | |
| B | Auth (email verification, sign-up with username), profiles, user_settings, user_pin_designs, pin_design_defaults; P1: design validation (TS + SQL), palette v1, "Flötet"; security foundation (`private` schema, REVOKE/GRANT, `assert_admin`) | A | ✓ |
| S1 | 3D spike, in parallel with C | Three.js | ✓ (results) |
| C | pin_registry, pins incl. is_favorite, species + aliases + seed import, private notes, quotas, restricted-area trigger | B | |
| D | favourite copies, self-favourite, counters | C | ✓ |
| E0 | image-processing spike | A | ✓ (results) |
| E | upload pipeline, sanitisation, storage policies, queue (all job types, final pass), reconciliation, "Delete image everywhere" | D, E0 | |
| F | reports, Turnstile + IP limit, admin functions with MFA, bulk privatisation, admin pin/image removal, account deletion | E | ✓ |
| G | `get_map_zones` | D | |
| P2/P3 | shared renderer (per S1) and Pin Creator editor | B, S1 | |
| H | frontend: auth UI, pin layer, forms, species autocomplete, gallery, favourites, profile | C–G, P2/P3 | ✓ |
| Later | remaining map controls in `world-map-foundation` (phases 7–12) | – | |

## 10. Test plan (approved)

- pgTAP (`supabase test db`) with simulated users (`SET LOCAL role`, `request.jwt.claims` with `aal1`/`aal2`):
  - Full RLS matrix for anon, owner, other user, admin with and without MFA.
  - Manipulation attempts (all denied): updates of `owner_id`, `pin_type`, `original_pin_id`, `visibility`, `pin_design_snapshot`; direct INSERT into `pins` / `pin_images`; reserved slot for someone else's pin or an existing/active image; activation by a normal user; favouriting private/own/favourite/deleted pins and duplicates; publishing a favourite; "delete everywhere" on someone else's image; admin functions as user, admin with aal1 and anon; writes to `admin_users`; UPDATE/DELETE on `moderation_actions`; private notes never leak (also on public pins).
  - Quotas: 10/40, 30, 30; deletion does not restore quota; self-favourite consumes none.
  - Restricted areas: private pin inside allowed; publishing denied; creating public inside denied; moving public into the zone denied via RPC and via direct UPDATE of latitude/longitude.
  - Deletion scenarios of section 3.4, account deletion (photos removed from other users' copies; other place data kept), bulk privatisation (logging, server-side re-verification, copies kept).
  - Meta-tests: every SECURITY DEFINER function has `search_path=''`; `has_function_privilege` for anon/authenticated exactly matches the allow-list; RLS enabled on every table; `favorite_count` equals the real count.
- Concurrency script against the local stack: 20 parallel publishes → exactly 10 succeed; 8 parallel uploads → exactly 7 slots; favourite copy with 5 inherited + 3 parallel uploads → exactly 2; blocking vs favouriting never yields a reference to a blocked image; activation vs "delete everywhere" and vs pin deletion (repeated) never leaves a mixed state or orphan file after the final pass; two `process-upload` calls → exactly one activation, active file unchanged; two workers never process a job twice (first run and final pass).
- Image lifecycle and queue: raw_cleanup keeps the active image readable; a completed raw_cleanup does not block a later image_purge; duplicate enqueue → one open job; retries; `failed` images are purged to `deleted`; job/status matrix (raw_cleanup on `pending` skipped; image_purge on `active`/`pending` refused; image_purge with remaining slots refused with alert); late raw upload after purge removed in the final pass; late WebP write after blocking removed after the lease; abandoned uploads freed after 3 h; magic-byte and size validation.
- artifact_cleanup: leftover file of an active image deleted while the active file stays readable (also from favourite copies); path = `storage_path` refused; current token with valid lease refused, deletable after expiry and a new claim; parallel artifact_cleanup and activation of the same token (repeated) never deletes the activated file; only the named object deleted; malformed/foreign paths refused with alert; duplicate enqueue → one open job; reconciliation classification per table row; unknown image_id → alert only.
- Vitest + fast-check: pin design validation (generated valid designs accepted; each single invalid change rejected; TS and SQL agree on shared fixtures); palette v1 checksum; component tests against a mocked Supabase client.
- Manual browser tests: registration, verification, password reset, admin MFA login, pin layer and zones, Pin Creator preview.

## 11. Known risks and assumptions

- HEIC decoding within Edge Function limits (spike E0).
- MapLibre v6 projection data for custom layers (spike S1).
- `amr` claim format and signed upload URL lifetime (verified before use).
- Raw uploads temporarily consume storage (up to 10 MB each) until cleanup.
- Storage capacity: with about 1 GB free storage and 7 × 300 kB images per fully illustrated pin (2.1 MB), roughly 476 such pins fit (about 488 if 1 GB = 1024 MB), before other storage and margins. A sustainable storage strategy must be evaluated before public launch; no purchases or new limits now.
- Retaining favourite copies (and their images) after voluntary deletion has legal implications (GDPR) that require review before broad launch.
- Docker Desktop licensing is free for personal use and small businesses; to be confirmed by the owner.