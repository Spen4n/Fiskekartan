# Requirements Document

## Introduction

This spec covers user accounts, profiles, settings and the pin system of Fiskekartan: normal pins, favourite copies, self-favourites, fish species, private notes, images, quotas, restricted areas, reports and moderation, administrators, in-app moderation notifications, account deletion, popularity-based map zones, the Pin Creator v1 and 3D pins on the map. It also covers the local Supabase environment and security structure these features depend on, and the technical spikes that must finish before dependent work.

Every requirement is derived from `.kiro/specs/accounts-and-pins/architecture-baseline.md` (the "Baseline"), from the project steering file `.kiro/steering/fiskekartan-guidelines.md` ("Steering (fiskekartan-guidelines.md)") or from an owner decision listed in the Owner Decisions section ("Owner decision D-n"). Each requirement lists its sources. Where an owner decision differs from the Baseline, the owner decision prevails for this spec; the Baseline file has not been edited and stays the original approved baseline (Owner decision D-38). Items that are not yet verified are listed under Pending Verification / Design Decisions. Items that remain undecided are listed under Open Questions.

**Out of scope:** remaining map controls (compass, zoom buttons, My Location), which stay in `world-map-foundation`; the 200 m water-proximity rule; user-controlled map tilt; an advanced 3D editor and Blender/.glb models; temporary hiding of reported content; email, push notifications and advanced messaging; email-address change; uploadable avatar images; a searchable directory or enumeration of accounts; email, push or real-time alerting for storage problems; paid services (including Supabase image transformations).

**Future work outside this spec (Owner decision D-32):** A separate technical and visual review of how the existing globe-to-flat-map transition is implemented (whether globe and flat map render simultaneously, exactly when the globe stops rendering, how layers and visibility are controlled, unnecessary double rendering, optimisation opportunities). This review belongs to `world-map-foundation`, changes nothing now, and the existing working map implementation stays until the review is done.

**Preserved:** the existing globe, the globe-to-map transition, the map styles and the MapLibre GL JS architecture.

## Glossary

- **Platform**: The complete Fiskekartan system (web client, Supabase backend, Edge Functions and scheduled jobs).
- **Web_Client**: The React/TypeScript browser application.
- **Auth_Service**: The Supabase Auth component handling registration, login, verification and password reset.
- **Database**: The local or hosted PostgreSQL database including its row-level security rules, functions and triggers.
- **RPC**: A Database function callable by the Web_Client through the API.
- **Pin_Service**: The set of RPCs and triggers that create, edit, publish, favourite and delete pins.
- **Image_Pipeline**: The upload, sanitisation, activation and failure handling for images, including the `process-upload` Edge Function.
- **Storage_Worker**: The scheduled deletion-queue worker that deletes files from Storage.
- **Reconciler**: The daily reconciliation job (`private.reconcile_storage()`) that compares Storage objects with image rows.
- **Moderation_Service**: The report submission and administrator functions for reports, removals, bulk privatisation and moderation notifications.
- **Map_Zone_Service**: The component that selects the representative pins shown on the map. Its method (Database function, client code or both) is decided after spike Z1; `get_map_zones` is the working name of the Database function.
- **Globe_Mode**: The map state at map zoom below `PROJECTION_TRANSITION_END` (currently 7), in which the world is shown as a globe (zoom below `PROJECTION_TRANSITION_START`, currently 5), including the back of the globe, or is blending from globe to flat map (projection transition, zoom 5 to 7).
- **Flat_Map_Mode**: The map state at map zoom greater than or equal to `PROJECTION_TRANSITION_END` (currently 7), after the transition from the globe to the flat world map has completed. `PROJECTION_TRANSITION_START` and `PROJECTION_TRANSITION_END` are defined in `src/config/mapConstants.ts` of `world-map-foundation`.
- **Visitable_Profile**: The public profile page of a user, reached through a public pin of that user or through a direct profile link. It shows the username and the personal Pin_Design even when the user has no public pin.
- **Storage_Alert**: A record of an unresolved storage problem raised by the Storage_Worker, the Reconciler or the Image_Pipeline, with problem type, time, status and error information.
- **Pin_Creator**: The editor in which a user designs a personal 3D pin.
- **Pin_Renderer**: The single shared renderer that draws a pin design in the editor preview, the profile and the map.
- **Pin_Design**: A JSON document of schemaVersion 1 and paletteVersion 1 with 1–3 shapes describing a 3D pin.
- **Palette_V1**: The fixed list of 48 colours indexed 0–47 defined in Baseline section 3.15.
- **Normal_Pin**: A row in `pins` with `pin_type = 'normal'`.
- **Favorite_Copy**: A permanently private row in `pins` with `pin_type = 'favorite'`, created as a snapshot of another user's public Normal_Pin.
- **Original_Pin**: The public Normal_Pin from which a Favorite_Copy was made.
- **Self_Favorite**: A Normal_Pin of the user with `is_favorite = true`.
- **Restricted_Area**: A verified, documented geographic area in `restricted_zones` with rule `no_publication`.
- **Admin**: A user with a row in `admin_users`.
- **MFA_Session**: A session whose JWT carries `aal = 'aal2'` (TOTP).
- **Guest**: A visitor who is not logged in. An account with an unverified email address is treated like a Guest.
- **Slot**: One of the seven image positions (0–6) of a pin, stored in `pin_images`.
- **Total_Removal**: Removal of an image everywhere, including all pins that reference the image.
- **Blocked_Reason**: The value of `images.blocked_reason`, which records why an image was blocked (`uploader`, `admin`, `privacy_request`, `account_deleted`).
- **Queue_Reason**: The value of `storage_deletion_queue.reason`, which records why a deletion job was created (`sanitized`, `unreferenced`, `uploader`, `admin`, `privacy_request`, `account_deleted`, `processing_failed`, `orphan`).
- **Stable_Error_Code**: One of `quota_exceeded`, `not_owner`, `restricted_area`, `image_unavailable`, `image_limit_reached`, `own_pin_use_toggle`, `reauthentication_required`, `processing_in_progress`, plus the approved extension codes `batch_group_finalized`, `invalid_ticket`, `username_taken`, `username_change_too_soon` and `invalid_username` (design.md, X11), and the extension codes `image_too_large` and `image_invalid` (D-39).
- **Popularity**: The number of active unique Favorite_Copies of a public Normal_Pin.
- **Notification**: A simple in-app message addressed to one user, created by an authorised server-side administrative moderation function, linked to the moderation action that caused it, and readable only by that user. A pin-removal Notification also carries a short pin-name snapshot (Requirement 30).
- **Logical_Admin_Action**: One administrative moderation decision as the owner perceives it. A single-transaction action (for example `admin_remove_pin` or an administrative image removal) is one Logical_Admin_Action. All bulk-privatisation batches that share one `batch_group_id` are together one Logical_Admin_Action, even though each batch runs in its own database transaction.
- **Pin_Popup**: The large pin detail panel (product spec §10), opened from the map, profiles and favourite lists; separate from the small hover or tap preview.
- **Spike**: A time-boxed technical investigation (S1, E0, F-verification, Z1) whose results gate dependent work.

## Owner Decisions

Date label for all decisions below: "Requirements review, round 1".

- **D-1**: The local environment and any Supabase cloud project use the same version-controlled migrations (Requirement 1).
- **D-2**: The round-trip test for pin designs is kept and covers storage in the database and read-back (Requirement 6).
- **D-3**: Private notes are optional, an empty note is allowed, the maximum is 5000 characters (Requirement 11).
- **D-4**: GDPR: the question must not block local development. A documented review of personal data handling must be completed before public deployment with real users' personal data, with special attention to Favorite_Copies retained after the original owner deletes content or the account. The current solution stays until the review says otherwise (Requirements 16 and 22).
- **D-5**: Docker Desktop is used under free licence terms for a personal development/hackathon project and is re-evaluated if usage changes. This does not approve installation (Requirement 1).
- **D-6**: Restricted areas: v1 includes the mechanism. The list may be empty when no verified boundaries exist. Boundaries are never constructed or assumed without reliable sources. Documentation states that the absence of a registered area does not mean fishing or publication is legally permitted there (Requirement 10).
- **D-7**: Background themes are exactly `lake` (default) and `deep_sea`. Both are dark and subdued, relatively simple, inspired by their water environment and must not compete visually with the map or UI. They are separate from the map styles `original` and `classic`, which are unchanged. This refines the examples in Baseline 3.8 (Requirement 5).
- **D-8**: Species seed: an initial hand-curated list of 20–30 common Swedish freshwater and coastal fish species, each scientific name verified against a reliable open source, sources and licences documented, list approved by the owner before import. The Swedish list is a practical MVP scope and no geographic limitation (Requirement 12).
- **D-9**: No uploadable avatar image in v1. The personal 3D pin is the profile picture (Requirement 4).
- **D-10**: A reporter (user or Guest) gets a clear immediate confirmation that the report was received, and no further feedback when the case closes (Requirement 23).
- **D-11**: In-app moderation notifications for affected content owners. This extends the Baseline (Requirement 30).
- **D-12**: Users cannot change their registered email address in v1 (Requirement 3).

Date label for decisions D-13 to D-16: "Requirements review, round 2". They detail D-11 (Requirement 30).

- **D-13**: WHEN `admin_remove_pin` removes a pin and its Favorite_Copies, THE Moderation_Service notifies the owner of the original (if that owner still exists) and every owner of a deleted Favorite_Copy. The copy-owner text briefly explains that the saved fishing spot was removed by an administrative action. Recipients are determined before pins and references are deleted. The reporter identity is never revealed (Requirements 24 and 30).
- **D-14**: On administrative image removal only the original uploader (`images.uploader_id`) is notified. Other users who had the image in their pins or copies get no image notification. If the uploader no longer exists, nobody is notified. User-initiated actions (removing an image from one's own gallery, "Delete image everywhere", deleting own pins, account deletion) generate no administrative notifications. Report dismissals generate no notification. De-duplication rule: each affected user receives at most one summarising Notification per Logical_Admin_Action, linked to the moderation action. If a pin removal and the image removals it causes affect the same user, the pin-removal Notification takes priority and no separate image Notification is created (Requirements 29 and 30).
- **D-15**: Bulk privatisation sends each affected owner one summarising Notification per Logical_Admin_Action, stating the number of affected pins and a short explanation (example: "12 of your fishing spots have been made private due to new restrictions in the area."). There is no per-pin Notification and no repeat because the action runs in several batches. All batches sharing a `batch_group_id` are one Logical_Admin_Action. Moderation-log traceability (one `moderation_actions` row per batch, item rows per pin, `batch_group_id`) is unchanged (Requirements 25 and 30).
- **D-16**: Unread Notifications are kept until the recipient marks them as read. Read Notifications are deleted automatically 30 days after they were first marked as read. Reopening or reading again does not restart the period. A scheduled cleanup job performs the deletion. Deleting Notifications never affects moderation logs. Account deletion removes all Notifications of the user (Requirements 22.6 and 30).

Date label for decisions D-17 to D-32: "Design review, round 3".

- **D-17**: Public profiles. A Visitable_Profile shows the username and the personal 3D pin design even when the user has no public pins. This replaces the earlier restriction that the design is readable only for users with a public pin. No searchable directory of all accounts is provided. Email, private pins, Favorite_Copies, private notes, settings that are not explicitly public and other protected account data stay protected. The mechanism follows least privilege and is tested so that private data cannot be read through it or through direct access to the underlying tables, with explicit attention to PostgreSQL views that bypass row-level security (Requirements 4, 8 and 29).
- **D-18**: Pin names in pin-removal Notifications. The Notification stores a short snapshot of the pin name (at most 80 characters, as pin names) taken before deletion. For a Favorite_Copy owner it is the name of the recipient's own copy. It is readable only by the recipient, rendered as plain text and never as HTML, and exposes no private information of other users. If no name is available the Notification is generic. Bulk-privatisation Notifications stay summaries (count and reason) without name lists. Retention and account-deletion rules are unchanged (Requirements 29 and 30).
- **D-19**: Storage alert overview. Internal storage alerts stay. A simple, secure admin overview (Admin with MFA_Session) lists unresolved storage problems with problem type, time, status and relevant error information, lets the Admin mark an alert as reviewed, and is refreshed manually. Marking as reviewed does not mark the underlying fault as resolved and deletes no file. No email, push or real-time monitoring. The overview must exist before public launch, may be implemented late and must not delay the pin system (Requirement 20).
- **D-20**: Publication form notice. The form for publishing public pins shows the exact text given in Requirement 10.12 (Requirement 10).
- **D-21**: "Flötet" default design. All three shapes have `gapAbove` = 0. Shapes, colours and sizes are unchanged. Users can still choose gaps in their own designs (Requirement 8).
- **D-22**: Guest reports. Turnstile is verified server-side. Each verification ticket is single-use. At most 5 guest reports per hour and 20 per rolling 24 hours per IP. IPs are represented only by salted hashes and those rows are deleted after 24 hours. Logged-in users are not subject to these IP limits (Requirement 23).
- **D-23**: Email change is unavailable in v1, including through direct Supabase Auth API calls. Hiding it in the UI is not sufficient. Implementation step A verifies whether Supabase Auth can block it; if not, this is reported and the project waits for an owner decision (Requirement 3).
- **D-24**: `profiles.avatar_path` is removed from the planned schema. The personal 3D pin is the only profile picture in v1 (Requirement 4).
- **D-25**: Map filters. For logged-in users all categories they may see (public pins, own private pins, own favourites = Favorite_Copies and Self_Favorites) are enabled by default. Filters are combinable and not persisted between visits (Requirements 5 and 26).
- **D-26**: Species sources. Provenance, sources and licences of the initial list are documented in a separate version-controlled file next to the seed migration. No new database columns in v1. The 20–30 species list is presented for approval before import (Requirement 12).
- **D-27**: The map-zone algorithm is not locked. Requirement 26 is algorithm-neutral and keeps the invariants. Spike Z1 compares three candidates, and the owner chooses the final method after the results are presented (Requirements 26 and 28).
- **D-28**: No fishing pins on the globe. In v1 no pins are shown in Globe_Mode. Pins are shown only after the transition to the flat world map has completed and are hidden again when the user returns to Globe_Mode. No visible pins are needed on the back of the globe or during the projection transition. The map-zone function need not be called in Globe_Mode (Requirements 26, 27 and 28). The zoom values were refined by D-33.
- **D-29**: Remaining verifications (HEIC, `amr`, signed upload URL lifetime, MapLibre v6 projection functions) stay open. If tests show that architecture or product requirements must change, this is reported before any change (Requirement 28).
- **D-30**: 3D rendering. S1 compares both approaches. Real 3D pins remain the first choice. Pre-rendered icons are not a permanent replacement without approval. Three.js is approved for 3D work but is installed only when the relevant implementation step is explicitly started with the owner's permission (Requirements 27 and 28).
- **D-31**: The GDPR review is a separate documented task before public launch with real users' personal data. It does not block local development and covers personal data, Favorite_Copies, image handling, account deletion and relevant retention periods (Requirement 22).
- **D-32**: Future review, outside this spec and with no change now: a separate technical and visual review of the globe-to-flat-map transition implementation. It belongs to `world-map-foundation` (see Introduction).

Date label for decision D-33: "Map review round". The map review is implemented in `world-map-foundation`: the globe-to-flat projection transition now runs over zoom 5 to 7 (previously 9 to 11), the UI panel threshold is 3 (previously 5), detailed map labels start at zoom 7, map colours blend over zoom 10 to 11 and terrain textures start at zoom 11.

- **D-33**: Pin visibility by zoom. Fishing pins may be shown from zoom 7, when the map is fully flat (zoom greater than or equal to `PROJECTION_TRANSITION_END`, currently 7). Pins are hidden below zoom 7 (globe and projection transition) and hidden again when the user zooms back below 7. The map-zone function is not called below zoom 7. The Web_Client detects Flat_Map_Mode with the existing constant `PROJECTION_TRANSITION_END` and no separate fixed zoom number. D-33 keeps D-28 and answers the design review items on pin visibility from zoom 11 and on detection by a zoom threshold (Requirements 26 and 27).

Date label for decisions D-34 to D-38: "Design review, final round".

- **D-34**: Profile access. Narrow server functions (RPCs) are used instead of publicly readable database views for profile data. Protection against account enumeration through list functions and against direct access to private tables stays. No special rate limit applies to individual profile lookups in v1. It is accepted that guessing a username can confirm that the username exists, because usernames are public (Requirements 4 and 8).
- **D-35**: Guest report tickets are valid for 10 minutes and can be used once (Requirement 23).
- **D-36**: Spike Z1 uses 1,000, 10,000 and 100,000 synthetic pins. A 1,000,000-pin test may be run if motivated to examine database scalability. The zoom levels 7, 9, 11, 14, 16 and 18 and the fast zoom 7 → 18 → 7 are approved (Requirement 28).
- **D-37**: Only the system's verified process may mark a Storage_Alert as resolved (`resolved_at`). An Admin may mark an alert as reviewed only (Requirement 20).
- **D-38**: `architecture-baseline.md` stays unchanged as the original approved baseline. `requirements.md` and `design.md` record all deviations and extensions.

Date label for decision D-39: "E0 review". Source: `spikes/image-processing/REPORT.md`.

- **D-39**: Client-side downscaling. Spike E0 found that a Supabase Edge Function (256 MB memory, 2 s hosted CPU per request, no native libraries such as sharp, Supabase image transformations paid and excluded) cannot decode and resize full-size phone photos (pure WASM codecs fail above about 3 to 6 MP). The responsibilities are split as follows (Requirement 17):
  - The Web_Client decodes the selected original, applies its orientation and scales it to at most 2048 px on the longest side before upload. Users can still select normal large phone photos up to 10 MB without resizing manually. The 10 MB limit applies to the file the user selects, and the uploaded file is the scaled one. The upload size limit stays 10 MB per uploaded file.
  - HEIC is decoded in the browser (Safari natively, other browsers through a WASM decoder in the Web_Client).
  - The server (Image_Pipeline, `process-upload`) stays the mandatory trust boundary. It verifies magic bytes and file type (JPEG, PNG, WebP, HEIC), reads the pixel dimensions before full decoding, rejects images whose longest side exceeds 2048 px (`image_too_large`), rejects invalid, truncated or corrupt files (`image_invalid`), applies EXIF orientation if still present and re-encodes approved images to WebP without EXIF, GPS or other metadata. The server no longer scales images down.
  - Originals are never publicly accessible and do not stay in Storage. The raw upload in `uploads-raw` is deleted by `raw_cleanup` after processing. Originals that the Web_Client never uploads never reach the server.
  - The Web_Client never relies on its own metadata removal; removal is guaranteed by the server.

Date label for decision D-40: "E0 follow-up review". It resolves PV-14.

- **D-40**: Image processing limits and retry handling (Requirement 17, Requirement 28).
  - The maximum of 2048 px on the longest side after client-side downscaling stays (D-39 is unchanged). This limit is not fully production-verified. Failures on the first request on a fresh (cold) worker may be caused by hosted CPU or memory limits.
  - The image processing lease is shortened from 10 minutes to 3 minutes. The hosted Edge Function wall-clock limit is 150 s on the free plan, which is shorter than the 3-minute lease. The processor writes the processed file only if at least 60 s of the lease remain.
  - `process-upload` makes at most one automatic retry after a transient function failure. The lease and retry rules are in Requirement 17.23 to 17.28.
  - Local processing times do not prove that the hosted 2 s CPU limit is met. Cloud CPU and memory verification is postponed until before publishing.

Date label for decisions D-41 to D-47: "Deletion and retention review". The decisions supersede the keep-forever and keep-images rules of Baseline 4.1, 4.3 and 4.7 and of the criteria marked "superseded by D-4x". Deviations of the current implementation are listed in design.md.

- **D-41**: Delete Permanently. Deleting an original pin permanently removes the pin and its images. Files are deleted from Storage, images are no longer reachable through other users' Favorite_Copies, and there is no extra "Delete these photos everywhere" choice. Technical metadata may remain temporarily as needed to perform and verify the deletion. Favorite_Copies keep their private snapshot of text, position and species (D-4). Exception: administrative removal for rule violations also deletes the affected Favorite_Copies (Requirement 16.2).
- **D-42**: Private original. When a public pin becomes private, other users, including owners of Favorite_Copies, immediately lose access to its images, enforced in the backend and in Storage. The owner keeps access. Copies keep frozen text and position. If the pin becomes public again, the images are accessible again under the access rules.
- **D-43**: Tombstones replace keep-forever. Images: unnecessary personal links (for example uploader_id) are removed as soon as safe deletion no longer needs them. Finally deleted image rows may be purged after 30 days (preliminary; technical suitability to be verified; the period must exceed the upload window, the lease, the final pass and the reconciler's 24-hour filter), only when no open job, remaining file or dependency needs the row. pin_registry: owner_id is not kept longer than needed after deletion. Rows may be purged when no image, Favorite_Copy or other valid dependency needs them. A minimal technical tombstone (id, deleted_at, admin_removed_at) stays as long as referential integrity and security need it. This supersedes "never deleted" in Requirements 14.7, 16.7, 19.2 and 22.4.
- **D-44**: Retention (preliminary; to be reviewed for security, data protection and legal obligations before public launch, task 28.1): completed deletion jobs 30 days; resolved storage alerts 90 days; closed reports 90 days after closing; moderation logs at most 12 months for minimised data; activity logs keep the existing 30 days. Open cases and unresolved technical problems are never purged automatically. Log and alert texts avoid user ids and other personal data unless necessary.
- **D-45**: Account deletion. Complete, safe account deletion is required before Fiskekartan opens to real users in a public service: own pins and private data follow the deletion rules, image files are not left publicly reachable, images are not left active after the owner account is gone, and remaining Favorite_Copies and technical references follow these decisions and data-protection requirements. Local development accounts and a bounded test demo are exempt for now. Task 20.10 stays open until implemented and verified.
- **D-46**: Username reuse. In v1 a username may be reused after the previous account is deleted. User ids stay stable and unique, and a new account never inherits data, permissions or relations of an earlier account. Protection against impersonation may be investigated separately.
- **D-47**: Existing local test debris (orphaned image, queue and registry rows) is left untouched for now. Tests were fixed to clean up after themselves. No one-off cleanup is made.
- **D-48**: Beautifier-ready pin popup. The large pin popup (product spec `docs/Fiskekartan_kravspecifikation_v0_3.md` §10, sketch `docs/design/03_pin_popup.png`, which shows information hierarchy, not exact proportions) must let its visual design be changed independently of its functionality, ahead of the Agent Gimp Beautifier stage: (1) presentation is separated from data loading, permission checks and business logic where reasonable; (2) one reusable panel opens from the map, profiles and favourite lists without per-view implementations; (3) proportions, content placement, colours, typography, animations, buttons and visual hierarchy can change without rewriting core functions; (4) functional contracts stay intact (editing, deletion, image gallery, species, favouriting, navigation, access control); (5) a short README names the presentation files, the logic files and the dependencies a redesign must respect; (6) no excessive splitting or large refactoring. Acceptance: another developer or AI agent can identify and change the popup's main visual parts without reviewing the whole codebase. No clickable placeholders that pretend to work: owner controls (edit pencil top right, delete bin bottom right with clear confirmation) appear only when they work; otherwise they stay out of the UI behind documented integration points.
- **D-49**: Publication date. `pins.published_at` records the FIRST time a Normal_Pin became public. A pin created private has null. Creating a public pin sets it to now(). Changing visibility to public sets it only when null. Making a pin private keeps it and re-publishing does not change it. Existing public Normal_Pins were backfilled with created_at (historical approximation). The column is written by the server only (direct updates are rejected) and Favorite_Copies never have one.
- **D-50**: Profile mini-maps deferred. Real geographic mini-map cards on profiles are deferred until after the Agent Gimp Beautifier stage. Profile pin cards get reserved placeholder areas, and no MapLibre or Three.js mini-map rendering is built before then.

## Requirements

### Requirement 1: Local development environment and secret handling

**User Story:** As a solo developer, I want a local Supabase environment with separate test data, so that I can build and test without affecting future real users or paying for services.

*Source: Baseline 2, 5.1; Owner decision D-1; Owner decision D-5.*

#### Acceptance Criteria

1. THE Platform SHALL provide a local environment with PostgreSQL, Auth, Storage, Edge Functions, SQL migrations and database tests.
2. THE Platform SHALL keep test data separate from data of future real users.
3. THE Platform SHALL operate without paid services and without Supabase built-in image transformations.
4. THE Platform SHALL keep the service role key and the Turnstile secret only in Edge Functions or in a local `.env` file.
5. THE Platform SHALL never expose secrets or private API keys (service role key, Turnstile secret) in the Web_Client or in Git-tracked files.
6. THE Platform SHALL use the same version-controlled database migrations for the local environment and for any Supabase cloud project, so both have identical database structure.
7. THE Platform SHALL use Docker Desktop under free licence terms for a personal development or hackathon project and SHALL re-evaluate the licence if the usage changes.
8. THE Platform SHALL treat the Docker Desktop licence decision as no approval to install any software.

### Requirement 2: Database and function security guarantees

**User Story:** As the project owner, I want every security-critical function to follow one strict checklist, so that data access is enforced by the backend and not by frontend visibility.

*Source: Baseline 5.1, 5.2, 10; Steering (fiskekartan-guidelines.md); Owner decision D-11.*

#### Acceptance Criteria

1. WHEN an authenticated-user function runs, THE Database SHALL derive the acting user from `auth.uid()` and reject the call when `auth.uid()` is null.
2. THE Database SHALL allow the anon allow-list functions `search_species`, `get_map_zones` and `submit_report` to run without a user and SHALL make them expose only what the permission matrix allows.
3. THE Database SHALL keep the internal service-role functions `claim_image_processing`, `activate_image` and `fail_image` uncallable by `anon` and `authenticated`.
4. THE Database SHALL keep every function outside the allow-lists uncallable by the public.
5. THE Database SHALL expose no function parameter that identifies the acting user.
6. THE Database SHALL execute every SECURITY DEFINER function with `search_path` set to the empty string and with fully qualified object names.
7. THE Database SHALL place internal helper functions in a non-exposed `private` schema.
8. THE Database SHALL revoke EXECUTE on all functions from PUBLIC, `anon` and `authenticated` by default and grant EXECUTE only according to an explicit allow-list.
9. THE Database SHALL limit EXECUTE for `claim_image_processing`, `activate_image` and `fail_image` to `service_role`.
10. THE Database SHALL limit EXECUTE for `anon` to `search_species`, `get_map_zones` and `submit_report`.
11. THE Database SHALL enable row-level security on every table, including the table that stores Notifications.
12. THE Database SHALL revoke default table privileges for `anon` and `authenticated` and grant back only the privileges required by the permission matrix in Baseline 5.2, extended by the Notification rules in Requirement 30.
13. WHEN a function rejects a request for a business reason, THE Database SHALL return one of the Stable_Error_Codes without internal details.
14. WHEN a user attempts to update `owner_id`, `pin_type`, `original_pin_id`, `visibility` or `pin_design_snapshot` of a pin directly, THE Database SHALL reject the update both through column privileges and through a trigger.
15. WHEN a user attempts to change `is_favorite` by a direct update, THE Database SHALL reject the update, because `is_favorite` changes only through `toggle_own_favorite`.
16. WHEN a user attempts to insert directly into `pins` or `pin_images`, THE Database SHALL reject the insert.
17. WHEN a user attempts to write to `admin_users` through the API, THE Database SHALL reject the write.
18. WHEN any update or delete is attempted on `moderation_actions`, THE Database SHALL reject the operation.
19. WHEN a user or Guest attempts to insert, alter or delete a Notification directly through the API, THE Database SHALL reject the operation, except that a recipient marks the recipient's own Notification as read only through the mark-as-read function defined in Requirement 30.
20. THE Database SHALL use `text` columns with CHECK constraints instead of enum types, UUID primary keys (except where the Baseline specifies otherwise), PostGIS geography for locations and `timestamptz` for timestamps.

### Requirement 3: Registration, email verification and password reset

**User Story:** As a visitor, I want to register with email, password and username and verify my email, so that I can use account features securely.

*Source: Baseline 3.7, 4.4; Owner decisions D-12 and D-23.*

#### Acceptance Criteria

1. WHEN a visitor registers, THE Auth_Service SHALL require an email address, a password and a username.
2. WHEN a visitor registers, THE Database SHALL accept only usernames of 3–20 characters consisting of `A–Z`, `a–z`, `0–9` and `_`.
3. WHEN a visitor registers with a username that equals an existing username ignoring letter case, THE Database SHALL reject the registration.
4. WHEN an account is created, THE Database SHALL reserve the chosen username for that account.
5. WHEN an account is created, THE Database SHALL create the `profiles` row, the `user_settings` row and a copy of the active default pin design for that user in the same operation.
6. WHILE the email address of an account is unverified, THE Platform SHALL give that account no account features and treat the account like a Guest.
7. WHEN a user requests a password reset, THE Auth_Service SHALL provide a password-reset flow by email.
8. THE Platform SHALL never expose any email address publicly.
9. THE Platform SHALL provide no function by which a user changes the registered email address in v1.
10. THE Platform SHALL keep email verification, login and password reset available.
11. IF a user attempts to change the registered email address, including through a direct Supabase Auth API call, THEN THE Platform SHALL reject the attempt, because hiding the function in the Web_Client is not sufficient.
12. WHEN the local environment is set up (implementation step A), THE Platform SHALL verify whether Supabase Auth can block email change for direct API calls, and IF it cannot, THEN THE Platform SHALL report this to the owner and wait for an owner decision (pending verification, see PV-9).

### Requirement 4: Profiles and username changes

**User Story:** As a user, I want a public profile showing my pin and public pins, so that other anglers can see what I share.

*Source: Baseline 3.1, 3.7, 4.4, 5.2; Owner decisions D-9, D-17, D-24 and D-34.*

#### Acceptance Criteria

1. THE Web_Client SHALL show on a profile the username, the personal 3D pin, the public pins of the user, and the current total number of active Favorite_Copies of the user's public pins.
2. THE Web_Client SHALL use the personal 3D pin as the profile picture and SHALL offer no upload of a separate avatar image in v1.
3. THE Platform SHALL compute the displayed favourite total as the current value and not as a historical value.
4. WHEN a user changes the username and the last change was less than 30 days ago, THE Database SHALL reject the change.
5. WHEN a user changes the username and the new value violates the username rules in Requirement 3, THE Database SHALL reject the change.
6. WHEN a username change succeeds, THE Database SHALL record the change time.
7. WHEN a visitor opens a Visitable_Profile, THE Database SHALL return the username and the personal Pin_Design of that profile, also when the user has no public pin, and no other data.
8. THE Web_Client SHALL link each public pin to the public profile of the pin creator.
9. THE Platform SHALL NOT provide an endpoint that lists or enumerates all accounts, so that profiles are reached only through a public pin or a direct profile link.
10. THE Database SHALL keep email addresses, private pins, Favorite_Copies, private notes, settings that are not explicitly public and all other protected account data unreadable through a Visitable_Profile.
11. THE Database SHALL hold no `profiles.avatar_path` column, because the personal 3D pin is the only profile picture in v1.
12. THE Database SHALL provide profile data to other users and Guests only through server functions with an exact key and not through publicly readable views, and SHALL apply no special rate limit to individual profile lookups in v1.
13. WHEN an account is deleted, THE Platform MAY let a new account use the username of the deleted account, and THE Database SHALL keep user ids stable and unique and SHALL NOT let the new account inherit data, permissions or relations of the earlier account (D-46).

### Requirement 5: User settings

**User Story:** As a user, I want to store my preferences, so that new pins and the map follow my choices.

*Source: Baseline 3.8, 4.4; Owner decision D-7 (refines the examples in Baseline 3.8); Owner decision D-25.*

#### Acceptance Criteria

1. THE Database SHALL store `default_pin_visibility` per user with default value `private`.
2. THE Database SHALL store `map_style` per user with allowed values `original` and `classic` and default value `original`.
3. THE Web_Client SHALL display `original` as "Fiskekartan Original" mapped to the code theme `archipelago`, and `classic` as "Classic" mapped to the code theme `base`.
4. THE Database SHALL store `background_theme` per user with the allowed values `lake` and `deep_sea` and the default value `lake`.
5. THE Web_Client SHALL draw both background themes dark and subdued, relatively simple and inspired by their water environment, so that neither competes visually with the map or the UI.
6. THE Platform SHALL treat background themes as separate from map styles.
7. THE Platform SHALL not persist the map category filters (public, own private, favourites) between visits and SHALL apply the defaults of Requirement 26.8 at the start of each visit.
8. THE Database SHALL allow only the owner to read and update the owner's `user_settings` row.

### Requirement 6: Pin design data model and validation

**User Story:** As a developer, I want one versioned, validated pin design format, so that the editor, profile, map and database agree on what a valid pin is.

*Source: Baseline 3.15, 4.4, 7; Owner decision D-2.*

#### Acceptance Criteria

1. THE Pin_Design SHALL contain `schemaVersion`, `paletteVersion` and a `shapes` array of 1–3 items ordered bottom to top.
2. THE Pin_Design validator SHALL accept for `shape` only sphere, cube, cone, cylinder, pyramid, torus, capsule, octahedron and heart.
3. THE Pin_Design validator SHALL accept for `color` only integers 0–47, for `size` only S, M and L, for `rotX` and `rotY` only multiples of 15 from 0 to 345, and for `gapAbove` only 0, 1 and 2.
4. IF a Pin_Design contains a position field, a `rotZ` field or any unknown key, THEN THE Pin_Design validator SHALL reject the design.
5. THE Platform SHALL apply identical validation rules in TypeScript and in the SQL function `is_valid_pin_design`.
6. WHEN the TypeScript and SQL validators are run on the shared fixtures, THE Platform SHALL show identical accept or reject results.
7. THE Database SHALL reject any write to `user_pin_designs.design_data` or `pin_design_defaults.design_data` that fails `is_valid_pin_design`.
8. THE Platform SHALL define Palette_V1 as a TypeScript constant with the 48 colours and index order given in Baseline 3.15.
9. WHEN the content of Palette_V1 changes, THE Platform SHALL fail a snapshot or checksum test.
10. THE Platform SHALL assign new version numbers to future palettes and keep the meaning of released palette indices unchanged.
11. FOR ALL valid Pin_Designs, serialising then parsing, and storing in the Database then reading back, SHALL produce a Pin_Design with unchanged shapes, colours, sizes, rotation values and gaps (round-trip property).

### Requirement 7: Pin Creator v1

**User Story:** As a user, I want to design my personal 3D pin from simple shapes, so that my pins are recognisable on the map.

*Source: Baseline 3.15, 7.*

#### Acceptance Criteria

1. THE Pin_Creator SHALL offer nine shapes: sphere, cube, cone, cylinder, pyramid, torus, capsule, octahedron and heart.
2. THE Pin_Creator SHALL offer the 48 colours of Palette_V1 and allow one colour per shape.
3. THE Pin_Creator SHALL allow a design of 1–3 shapes with sizes Small, Medium and Large.
4. THE Pin_Creator SHALL allow rotation of each shape around the X axis and the Y axis in 15° steps and SHALL offer no user-controlled Z rotation.
5. THE Pin_Renderer SHALL place the centre points of all shapes on a common vertical Y axis and position the shapes vertically without user control of sideways movement.
6. THE Pin_Renderer SHALL compute each shape's height from its bounding box after rotation, stack shapes bottom-up with the `gapAbove` value and centre each bounding box on the Y axis.
7. THE Pin_Creator SHALL allow the user to change the stacking order of the shapes.
8. THE Pin_Creator SHALL provide a rotatable 3D preview of the design.
9. THE Pin_Creator SHALL use the same Pin_Renderer as the profile and the map.
10. WHEN a user saves a design, THE Database SHALL store the design in `user_pin_designs` only if the design is valid.
11. THE Platform SHALL keep the Pin_Design data model extensible for future advanced designs and .glb models without providing an advanced editor in v1.

### Requirement 8: Default pin and design propagation

**User Story:** As a user, I want a ready-made pin from the start and consistent pins after I change my design, so that I never have a pin without a design.

*Source: Baseline 3.15, 4.4, 5.2; Owner decisions D-17 and D-21.*

#### Acceptance Criteria

1. WHEN an account is created, THE Database SHALL copy the active default design into `user_pin_designs` for the new user.
2. THE Database SHALL hold at most one active row in `pin_design_defaults`.
3. THE Database SHALL define default version 1 "Flötet" as, bottom to top: cone size M colour index 0 rotX 180 rotY 0 gapAbove 0; sphere size M colour index 9 rotation 0/0 gapAbove 0; cylinder size S colour index 15 rotation 0/0 gapAbove 0. Users can still choose gaps in their own designs.
4. WHEN the default design is changed in the future, THE Platform SHALL apply the new default only to new accounts and leave existing user designs and frozen snapshots unchanged.
5. WHEN a user changes the personal design, THE Platform SHALL show the new design on all existing and future Normal_Pins of that user.
6. THE Platform SHALL keep the design snapshot stored in each Favorite_Copy unchanged when the creator changes the personal design.
7. WHILE a Normal_Pin has visibility `private`, THE Pin_Renderer SHALL draw the personal design with a small floating padlock.
8. THE Platform SHALL treat the padlock and the popularity flames as rendering only and SHALL NOT store them in the Pin_Design.
9. THE Database SHALL let other users and Guests read the personal Pin_Design of a user only for a Visitable_Profile and as needed to render that user's visible public pins, through a restricted read-only mechanism with least privilege.
10. THE Database SHALL expose through that mechanism no email address, no private profile data, no settings and no other sensitive data.
11. THE Database SHALL implement that mechanism so that it does not bypass row-level security and gives no access beyond the data allowed in Requirement 4.7 and in criterion 9, including when the mechanism is a view that runs with the privileges of its owner.
12. THE Database SHALL keep the underlying tables `profiles` and `user_pin_designs` unreadable for other users and Guests except through that mechanism.

### Requirement 9: Normal pin creation, editing and deletion

**User Story:** As a user, I want to create and manage my fishing spots, so that I can keep a map of places I fish.

*Source: Baseline 3.1, 4.1, 6.1; Steering (fiskekartan-guidelines.md).*

#### Acceptance Criteria

1. WHEN a user creates a Normal_Pin, THE Pin_Service SHALL require latitude, longitude, a place name and a permit status of `yes`, `no` or `unknown`.
2. THE Pin_Service SHALL accept a place name of 1–80 characters after trimming, permit information of at most 500 characters and a description of at most 2000 characters.
3. THE Pin_Service SHALL accept latitude between −90 and 90 and longitude between −180 and 180.
4. THE Pin_Service SHALL accept optional permit information, description, fish species, images and a private note.
5. WHEN a user creates a Normal_Pin without choosing a visibility, THE Pin_Service SHALL use the value of the user's `default_pin_visibility`.
6. WHEN a user places a pin, THE Web_Client SHALL support placement by map click and by an explicit user GPS request.
7. THE Web_Client SHALL not track the user's location in the background.
8. THE Pin_Service SHALL allow the owner to edit, move, delete and change the visibility of the owner's Normal_Pin.
9. THE Database SHALL allow a visitor to read public Normal_Pins and allow an owner to read the owner's own pins.
10. WHEN a user deletes a Normal_Pin that has images shared with Favorite_Copies of other users, THE Web_Client SHALL explain that photos saved in other users' favourites remain and offer the choice "Delete these photos everywhere".
11. THE Pin_Service SHALL create pins only through RPCs that apply the quota rules and the restricted-area rules.
12. THE Platform SHALL structure pin creation and editing so that a server-side proximity validation step can be added later without redesigning the pin system.
13. THE Platform SHALL keep the 200 m water-proximity check inactive in this version, because the rule is deferred until after the MVP.
14. WHEN a user deletes an original Normal_Pin, THE Web_Client SHALL show a confirmation that the pin and its images are removed permanently, with no extra choice for photos (D-41).

### Requirement 10: Publication and restricted areas

**User Story:** As a user, I want my private pins to stay private and public pins to respect restricted areas, so that sharing is safe and lawful.

*Source: Baseline 3.1, 3.12, 5.3, 6.9; Owner decisions D-6 and D-20.*

#### Acceptance Criteria

1. WHEN a pin is inserted with visibility `public`, changed from `private` to `public`, or has its location changed while public, and the pin location intersects a currently valid Restricted_Area, THE Database SHALL reject the write with the error code `restricted_area`.
2. THE Database SHALL apply the restricted-area rule to every write path, including direct updates of latitude and longitude.
3. WHILE a Normal_Pin has visibility `private`, THE Database SHALL accept the pin inside a Restricted_Area.
4. THE Database SHALL change visibility of a pin only through `set_pin_visibility`.
5. WHEN a new Restricted_Area is added, THE Platform SHALL leave existing public pins inside the area unchanged.
6. THE Platform SHALL load Restricted_Areas only through administrator-run migrations with a non-empty `source_url`.
7. THE Platform SHALL use only verified, documented sources for geographic boundaries and SHALL construct or assume no boundary without a reliable source.
8. THE Platform SHALL include the restricted-area mechanism in v1 and SHALL accept an empty list of Restricted_Areas when no verified boundaries exist.
9. THE Platform SHALL state in its documentation that the absence of a registered Restricted_Area does not mean that fishing or publication is legally permitted at that location.
10. THE Database SHALL allow any visitor to read Restricted_Areas.
11. WHEN an Admin makes an Original_Pin private, THE Platform SHALL keep all Favorite_Copies of that pin.
12. WHEN a user opens the form for publishing a public pin (creating a public pin or changing a pin to public), THE Web_Client SHALL show the notice "Always check local fishing regulations and restrictions before publishing a fishing spot. The absence of a marked restricted area does not guarantee that fishing or publishing is permitted."

### Requirement 11: Private notes

**User Story:** As a pin owner, I want an optional private note on a pin, so that I can record details that nobody else sees.

*Source: Baseline 3.9, 4.1, 5.2; Owner decision D-3.*

#### Acceptance Criteria

1. THE Database SHALL allow at most one optional private note per pin, with a maximum length of 5000 characters and no minimum length, so that an empty note is allowed.
2. THE Database SHALL allow only the pin owner to read, create and update the private note, including on public pins.
3. WHERE a pin is a Favorite_Copy, THE Database SHALL allow the copy owner to keep a separate private note on that copy.
4. WHEN a pin is deleted, THE Database SHALL delete the private note of that pin.
5. THE Platform SHALL not expose private notes to any other user through any function, view or Storage path.

### Requirement 12: Fish species

**User Story:** As a user, I want to tag pins with fish species chosen from a central register, so that species data is consistent and searchable.

*Source: Baseline 3.5, 4.2; Owner decisions D-8 and D-26.*

#### Acceptance Criteria

1. THE Database SHALL hold the species register in `species` and allow only migrations to create or change species.
2. THE Database SHALL expose only species with status `approved` to users.
3. WHEN a user types part of a species name or alias in the species input, THE Web_Client SHALL suggest matching species using case-insensitive, diacritic-sensitive substring search on names and aliases (å, ä and ö are distinct letters; for example "abb" or "borre" suggests "Abborre", "gädda" finds "Gädda" and "Näbbgädda" but "gadda" finds nothing; owner decision, task 26.5), showing each suggestion with the specific name that matched (an established name or the alias text) as headline, with the scientific name underneath.
4. THE Database SHALL treat alias search as case-insensitive and diacritic-sensitive and store every official name also as an alias.
5. THE Database SHALL accept at most 15 species per pin, including Favorite_Copies, and a unique sort order 0–14 per pin.
6. THE Platform SHALL not treat species mentioned only in the description as structured species and SHALL not include them in geographic aggregations.
7. WHEN a Favorite_Copy is created, THE Pin_Service SHALL copy the species relations of the Original_Pin.
8. THE Database SHALL allow `anon` to call `search_species`.
9. THE Platform SHALL seed the species register with an initial hand-curated list of 20–30 common Swedish freshwater and coastal fish species.
10. THE Platform SHALL verify each scientific name in the initial list against a reliable open source (for example Dyntaxa or GBIF) and document the provenance, sources and licence terms in a separate version-controlled file next to the seed migration.
11. THE Platform SHALL present the initial species list to the owner for approval before the import.
12. THE Platform SHALL specify the exact source and import method in the design and SHALL add no database columns for provenance or licence data in v1.
13. THE Platform SHALL treat the Swedish species list as a practical MVP scope and SHALL NOT restrict species or pins to Sweden.
14. THE Database SHALL support a future global species database with more than 100 species.

### Requirement 13: Creation quotas

**User Story:** As the project owner, I want server-side creation limits, so that abuse is limited and the limits cannot be bypassed.

*Source: Baseline 3.10, 4.5, 6.1.*

#### Acceptance Criteria

1. WHEN a user publishes a pin (creates a public pin or changes private to public) and the user already has 10 publish events in the last 24 hours or 40 in the last 7 days, THE Pin_Service SHALL reject the request with the error code `quota_exceeded`.
2. WHEN a user creates a private Normal_Pin and the user already has 30 such events in the last 24 hours, THE Pin_Service SHALL reject the request with the error code `quota_exceeded`.
3. WHEN a user creates a Favorite_Copy and the user already has 30 such events in the last 24 hours, THE Pin_Service SHALL reject the request with the error code `quota_exceeded`.
4. THE Pin_Service SHALL count every creation of a Favorite_Copy as a quota event, including the re-creation of a copy of the same original after the earlier copy was deleted.
5. THE Pin_Service SHALL evaluate quotas over rolling windows on the server.
6. THE Pin_Service SHALL keep the private-pin quota and the favourite-copy quota separate from each other and from the publish quota.
7. WHEN a user edits a pin or toggles Self_Favorite, THE Pin_Service SHALL consume no quota.
8. WHEN a user deletes a pin, THE Pin_Service SHALL leave the consumed quota unchanged.
9. WHEN concurrent requests from the same user arrive, THE Pin_Service SHALL serialise the quota check per user so that the limits cannot be exceeded.
10. THE Database SHALL record each quota event in `pin_activity_log`, deny API access to that table and purge rows older than 30 days.

### Requirement 14: Favourite copies

**User Story:** As a user, I want to save another angler's public pin as my own private copy, so that I can keep and adapt it for myself.

*Source: Baseline 3.2, 3.3, 4.1, 5.2, 6.2.*

#### Acceptance Criteria

1. WHEN a user favourites another user's public Normal_Pin, THE Pin_Service SHALL create an independent Favorite_Copy with visibility `private`.
2. THE Pin_Service SHALL copy place name, coordinates, description, permit status and information, fish species, references to the active images of the original, and a frozen snapshot of the original creator's Pin_Design.
3. THE Pin_Service SHALL copy only Slots in state `active` whose image status is `active` and SHALL NOT copy reserved Slots.
4. IF a user attempts to favourite the user's own pin, THEN THE Pin_Service SHALL reject the request with the error code `own_pin_use_toggle`.
5. IF a user attempts to favourite a pin that is private, deleted, itself a Favorite_Copy or not a Normal_Pin, THEN THE Pin_Service SHALL reject the request.
6. THE Database SHALL allow at most one active Favorite_Copy per user per Original_Pin.
7. THE Database SHALL keep every Favorite_Copy private and SHALL reject publishing a Favorite_Copy or converting it into a Normal_Pin.
8. THE Pin_Service SHALL allow the copy owner to edit place name, coordinates, description, fish species, permit status and information, the private note and the image gallery of the copy.
9. WHEN the original is edited, THE Platform SHALL leave all Favorite_Copies unchanged.
10. WHEN a user removes a Favorite_Copy, THE Web_Client SHALL require confirmation.
11. WHEN a Favorite_Copy is created or deleted, THE Database SHALL update `favorite_count` of the Original_Pin so that it equals the real number of active Favorite_Copies.
12. THE Platform SHALL not treat Favorite_Copies as public fishing spots.
13. THE Database SHALL make a Favorite_Copy readable only by its owner, so that other users cannot see or report the copy as a pin.
14. THE Platform SHALL allow an image shown in a Favorite_Copy to be reported as an image through the report flow in Requirement 23.
15. WHEN the original of a Favorite_Copy is deleted or private, THE Database SHALL NOT let the copy owner read the original's images, and the copy SHALL keep its frozen text, position and species (D-41, D-42).

### Requirement 15: Self-favourites

**User Story:** As a user, I want to mark my own pins as favourites, so that I can find them quickly without creating copies.

*Source: Baseline 3.3, 6.3.*

#### Acceptance Criteria

1. WHEN a user toggles the favourite mark on the user's own Normal_Pin, THE Pin_Service SHALL flip `is_favorite` on the existing pin and create no copy.
2. IF a user toggles the favourite mark on a pin the user does not own or on a Favorite_Copy, THEN THE Pin_Service SHALL reject the request.
3. WHEN a user toggles Self_Favorite, THE Pin_Service SHALL leave `favorite_count` and all quotas unchanged.
4. THE Web_Client SHALL show under "My favourites" every Favorite_Copy and every Self_Favorite of the user.
5. THE Platform SHALL keep a Self_Favorite fully editable.
6. THE Platform SHALL exclude Self_Favorites from Popularity.
7. WHEN a user removes the favourite mark, THE Pin_Service SHALL keep the pin.

### Requirement 16: Deletion and moderation outcomes for favourite copies

**User Story:** As a user, I want predictable outcomes for my favourite copies when originals change or are removed, so that I know what I keep.

*Source: Baseline 3.4, 6.10, 11; Owner decision D-4.*

#### Acceptance Criteria

1. WHEN an Original_Pin is made private or is voluntarily deleted, THE Platform SHALL keep all its Favorite_Copies including their images.
2. WHEN an Admin removes a whole Original_Pin for a serious violation, THE Moderation_Service SHALL delete all Favorite_Copies of that original.
3. WHEN an Admin removes a disallowed image, THE Moderation_Service SHALL remove the image from all pins including Favorite_Copies.
4. WHEN an uploader chooses "Delete image everywhere", THE Image_Pipeline SHALL remove the image from all pins including Favorite_Copies.
5. WHEN an uploader deletes the account, THE Platform SHALL remove all images uploaded by that user from all pins and keep the remaining place data of other users' Favorite_Copies.
6. WHEN an Original_Pin is voluntarily deleted, THE Database SHALL keep its `pin_registry` row without content.
7. THE Database SHALL never delete rows in `pin_registry`.
8. THE Platform SHALL keep the retention of Favorite_Copies after the original owner deletes content or the account as currently specified until the GDPR review in Requirement 22 says otherwise.
9. WHEN an Original_Pin is deleted by its owner, THE Platform SHALL delete the pin and its images permanently and SHALL keep each Favorite_Copy's private snapshot of text, position and species without the images of the original (D-41).
10. WHEN an Original_Pin is made private, THE Platform SHALL keep each Favorite_Copy's frozen text and position and SHALL deny the copy owner access to the original's images (D-42).
11. WHEN an Admin removes a whole Original_Pin for a rule violation, THE Moderation_Service SHALL also delete the affected Favorite_Copies (D-41, existing criterion 16.2).
12. THE Database SHALL keep for a deleted Original_Pin only a minimal technical pin_registry tombstone (id, deleted_at, admin_removed_at) for as long as referential integrity and security need it, SHALL NOT keep owner_id longer than needed after deletion, and SHALL purge the row when no image, Favorite_Copy or other valid dependency needs it (D-43).

### Requirement 17: Image upload and sanitisation

**User Story:** As a user, I want to attach photos to pins, so that I can show a fishing spot; and as an owner, I want photos sanitised, so that location data in photos is never exposed.

*Source: Baseline 3.6, 4.3, 6.4.*

#### Acceptance Criteria

1. WHEN a user requests an upload, THE Image_Pipeline SHALL accept only JPEG, PNG, WebP and HEIC files of at most 10 MB (HEIC support pending verification, see PV-1).
2. WHEN a user requests an upload, THE Image_Pipeline SHALL verify that the user owns the pin (a Normal_Pin or a Favorite_Copy) and reserve the lowest free Slot from 0 to 6.
3. IF all seven Slots of the pin are in use, THEN THE Image_Pipeline SHALL reject the request with the error code `image_limit_reached`.
4. THE Image_Pipeline SHALL accept uploads only through signed upload URLs and SHALL give no user a way to read the raw uploaded file through the API.
5. WHEN an uploaded file is processed, THE Image_Pipeline SHALL verify the file type by its magic bytes, apply the EXIF orientation if it is still present and store the image as WebP without EXIF, GPS or any other metadata. The Image_Pipeline does not scale images down (D-39); the Web_Client scales them before upload (criterion 15).
6. THE Image_Pipeline SHALL remove EXIF and GPS metadata on the server before any other user can access the image.
7. WHEN two processing requests for the same image arrive, THE Image_Pipeline SHALL activate the image exactly once and return `processing_in_progress` to the other request while a valid lease exists.
8. THE Image_Pipeline SHALL never overwrite an activated file and SHALL write each processing attempt to a new path.
9. IF processing fails, THEN THE Image_Pipeline SHALL mark the image `failed`, remove the reservation and schedule the removal of stored files.
10. WHEN an image stays in status `pending` for more than 3 hours, THE Image_Pipeline SHALL mark the image `failed`, remove the reservation and schedule the removal of stored files.
11. WHEN processing finishes, THE Image_Pipeline SHALL schedule the deletion of the raw file.
12. WHILE an image is pending, THE Web_Client SHALL show the user a preview from the local file.
13. THE Image_Pipeline on the server SHALL be responsible for validation, sanitisation and storage of every uploaded image, independent of the Web_Client preview.
14. THE Database SHALL allow only the pin owner to see the owner's own reserved Slots, shown as "processing".
15. WHEN a user selects an image of at most 10 MB, THE Web_Client SHALL decode the selected original, apply its orientation, scale it to at most 2048 px on the longest side and upload the scaled file, so that the user does not have to resize large phone photos manually (D-39).
16. WHEN the selected file is a HEIC file, THE Web_Client SHALL decode it in the browser, natively where the browser supports it and otherwise with a WASM decoder in the Web_Client (HEIC support pending verification, see PV-1).
17. THE Image_Pipeline SHALL accept at most 10 MB per uploaded file, and the Web_Client SHALL upload only the scaled file and never the full-size original.
18. WHEN an uploaded file is processed, THE Image_Pipeline SHALL read the pixel dimensions from the file header before decoding the image.
19. IF the longest side of an uploaded image exceeds 2048 px, THEN THE Image_Pipeline SHALL reject the upload with the error code `image_too_large` and SHALL not scale the image.
20. IF an uploaded file is invalid, truncated or corrupt, THEN THE Image_Pipeline SHALL reject the upload with the error code `image_invalid`, even when a decoder could recover part of the image.
21. THE Image_Pipeline SHALL not depend on EXIF, GPS or other metadata removal in the Web_Client, and SHALL guarantee removal on the server (criterion 6).
22. THE Image_Pipeline SHALL delete the raw upload in `uploads-raw` after processing through `raw_cleanup` (Requirement 20.4), so that no original file stays in Storage and no original is publicly accessible.
23. THE Image_Pipeline SHALL grant each processing lease for 3 minutes (D-40) and SHALL write the processed file only if at least 60 s of the lease remain.
24. WHEN `process-upload` fails with a transient function failure, THE Image_Pipeline SHALL make at most one automatic retry.
25. THE Image_Pipeline SHALL grant a new processing lease for an image only when the previous lease has been ended safely through `fail_image` or `activate_image` or has expired, so that the same image is never processed concurrently by two processors.
26. WHEN a retry arrives and the outcome of the first call is unknown, THE Image_Pipeline SHALL return success without processing again if the image is already `active`, and SHALL return `processing_in_progress` if a valid lease exists.
27. THE Image_Pipeline SHALL let each processing lease expire after 3 minutes, so that no upload stays in `processing_in_progress` permanently, and SHALL fail abandoned `pending` images after 3 hours through the job in criterion 10.
28. IF all processing attempts for an upload fail, THEN THE Web_Client SHALL show the user an understandable error and offer a new upload request, and THE Image_Pipeline SHALL apply the ownership check, the image limit and the quota rules to that new request without exception.

### Requirement 18: Image limits and sharing

**User Story:** As a user, I want images to be shared efficiently between a pin and its copies, so that storage is not duplicated and limits are fair.

*Source: Baseline 3.6, 4.3.*

#### Acceptance Criteria

1. THE Database SHALL limit each pin to 7 images, counting inherited references and own uploads together.
2. THE Database SHALL enforce the limit of 7 images under concurrent requests.
3. THE Platform SHALL store one physical file per image and allow several pins to reference the same file.
4. THE Pin_Service SHALL allow a copy owner to upload own images to the copy and to remove any image reference from the copy.
5. WHEN a copy owner removes an image reference, THE Platform SHALL remove only that reference and leave the image on the original and on other copies.
6. WHEN a pin is deleted, THE Platform SHALL remove only the references of that pin and keep each file while valid references remain.
7. THE Database SHALL allow a reserved Slot only for an image in status `pending` that was uploaded to that pin by the pin owner in the same transaction.
8. THE Database SHALL allow an active Slot only for an image in status `active`.
9. THE Database SHALL allow a Slot to change state only from `reserved` to `active`, and only through `activate_image`.

### Requirement 19: Image lifecycle and removal

**User Story:** As an uploader or administrator, I want to remove images everywhere, so that unwanted or private content disappears completely.

*Source: Baseline 3.4, 3.6, 4.3, 6.5.*

#### Acceptance Criteria

1. THE Database SHALL allow image status transitions only in the forward order: `pending` to `active`, `failed` or `blocked`; `active` to `unreferenced` or `blocked`; `failed`, `unreferenced` or `blocked` to `deleted`.
2. THE Database SHALL keep image rows permanently with status `deleted` as a tombstone.
3. WHEN the last reference of an active image is removed, THE Platform SHALL set the image status to `unreferenced` and schedule the purge of its files.
4. WHEN the last reservation of a `pending` image is removed, THE Platform SHALL set the image status to `failed` and schedule the purge of its files.
5. WHEN an uploader chooses "Delete image everywhere" for the uploader's own image, THE Web_Client SHALL show a clear confirmation dialog before the request is sent.
6. WHEN an uploader requests "Delete image everywhere", THE Image_Pipeline SHALL verify on the server that the caller is the uploader of the image, set the image status to `blocked` with Blocked_Reason `uploader`, remove all references and schedule the purge.
7. IF a user requests "Delete image everywhere" for an image uploaded by another user, THEN THE Image_Pipeline SHALL reject the request with the error code `not_owner`.
8. WHEN an Admin with an MFA_Session removes an image, THE Moderation_Service SHALL set the image status to `blocked` with Blocked_Reason `admin`, remove all references, schedule the purge and log the action.
9. WHEN an image is removed through a privacy request, THE Platform SHALL use the Blocked_Reason `privacy_request`.
10. THE Database SHALL use `blocked_reason` only to record why an image was blocked, and SHALL use the deletion-queue `reason` only to record why a deletion job was created, each with the values given in Baseline 4.3.
11. WHEN an image is blocked, THE Platform SHALL not allow any new reference to that image.
12. IF a user attempts to reference an image that is not active, THEN THE Pin_Service SHALL reject the request with the error code `image_unavailable`.
13. WHEN the Platform removes an image from all pins, THE Platform SHALL use one common retirement mechanism for ordinary reference removal, uploader removal, administrator removal, privacy removal and account deletion.
14. WHEN an original Normal_Pin is deleted by its owner, THE Image_Pipeline SHALL retire all images uploaded to that pin everywhere, delete their files from Storage and make them unreachable through Favorite_Copies (D-41).
15. WHEN an image is retired, THE Database SHALL remove personal links such as uploader_id as soon as safe deletion no longer needs them (D-43).
16. WHEN 30 days have passed since an image row reached status deleted (preliminary, D-43), THE scheduled cleanup job SHALL purge the row if no open deletion job, remaining file or dependency needs it, and THE Database SHALL allow this purge through a narrow exception to the forward-only rule.
17. THE Platform SHALL choose the purge period of criterion 19.16 so that it exceeds the upload window, the processing lease, the final pass and the 24-hour filter of the reconciler.

### Requirement 20: Storage cleanup and reconciliation

**User Story:** As the project owner, I want deleted images to disappear from Storage reliably, so that storage does not fill with orphans and removed content does not linger.

*Source: Baseline 6.6, 6.7, 11; Owner decisions D-19 and D-37.*

#### Acceptance Criteria

1. THE Storage_Worker SHALL claim deletion jobs so that two workers never process the same job at the same time.
2. THE Storage_Worker SHALL retry failed jobs with growing back-off and raise an alert after 10 attempts.
3. WHEN a deletion job runs, THE Storage_Worker SHALL delete files immediately and complete the job only at or after the final-pass time, which is the latest of now, the upload window end and the processing lease end of the image.
4. WHEN a `raw_cleanup` job runs for an image whose status is not `pending`, THE Storage_Worker SHALL delete only the raw file and clear `raw_path`.
5. WHEN an `image_purge` job runs for an image whose status is `unreferenced`, `blocked`, `failed` or `deleted` and which has no Slot rows, THE Storage_Worker SHALL delete the raw file and all files under the image's processed folder and set the image status to `deleted`.
6. WHEN an `artifact_cleanup` job runs for a path of the form `{image_id}/{token}.webp` that differs from the image's `storage_path` and whose token is not the current processing token or whose lease has expired, THE Storage_Worker SHALL delete exactly that one object.
7. IF a job violates its preconditions, THEN THE Storage_Worker SHALL refuse the job, delete nothing and log an alert.
8. THE Database SHALL allow at most one open job per image and job type, and per object path for `artifact_cleanup`.
9. WHEN a deletion job completes, THE Database SHALL allow later jobs for the same image and type.
10. THE Reconciler SHALL run daily and, for Storage files older than 24 hours, SHALL schedule `artifact_cleanup` for stray processed files of active or pending images, `raw_cleanup` for late raw files of active images, and `image_purge` for any file of failed, unreferenced, blocked or deleted images.
11. IF the Reconciler finds a file with an unknown image id, THEN THE Reconciler SHALL raise an administrator alert and delete nothing.
12. WHEN a processor tries to write after its lease expired, THE Image_Pipeline SHALL refuse the write so that no late file stays after blocking or the final pass.
13. WHEN the Storage_Worker, the Reconciler or the Image_Pipeline raises a storage alert, THE Platform SHALL record it as a Storage_Alert with problem type, time, status and relevant error information.
14. THE Platform SHALL provide an Admin overview that lists unresolved Storage_Alerts with problem type, time, status and relevant error information.
15. WHEN the storage-alert overview or the mark-as-reviewed function is called, THE Database SHALL require a row in `admin_users` and an MFA_Session, and SHALL reject the call otherwise.
16. WHEN an Admin marks a Storage_Alert as reviewed, THE Platform SHALL record the alert as reviewed, SHALL NOT mark the underlying fault as resolved and SHALL NOT delete any file.
17. THE Platform SHALL refresh the storage-alert overview only when the Admin refreshes it manually.
18. THE Platform SHALL send no email and no push notification and provide no real-time monitoring for Storage_Alerts.
19. THE Platform SHALL provide the storage-alert overview before public launch and SHALL NOT let its implementation delay the pin system.
20. THE Platform SHALL set a Storage_Alert to resolved (`resolved_at`) only through a verified system process and SHALL provide no Admin function that marks an alert as resolved.
21. THE Platform SHALL NOT include user ids or other personal data in Storage_Alert details or storage log texts unless they are necessary to handle the alert (D-44).

### Requirement 21: Image access and privacy in storage

**User Story:** As a user, I want private image content never to become public, so that my private pins stay private.

*Source: Baseline 3.6, 5.4, 11.*

#### Acceptance Criteria

1. THE Platform SHALL keep all Storage buckets private.
2. THE Platform SHALL allow reading from `pin-images` only for an active image that has at least one active Slot on a pin the requester may read, and SHALL allow Guests to read images of public pins.
3. THE Platform SHALL allow writes to `pin-images` only by `service_role`.
4. THE Platform SHALL provide no read policy on `uploads-raw` for `anon` and `authenticated`.
5. THE Platform SHALL limit the `uploads-raw` bucket to 10 MB per file and to the MIME types JPEG, PNG, WebP and HEIC.
6. THE Platform SHALL issue signed read URLs with a validity of 10 minutes, fetch them in batches and upload files with `Cache-Control: max-age=600`.
7. THE Platform SHALL document the limitation that signed URLs already issued and cached copies may remain usable for about 10 minutes after an image is blocked, and that browser caches and screenshots cannot be revoked (see Known Limitations).
8. THE Platform SHALL never make private image content public through Storage permissions.
9. WHEN a public Original_Pin becomes private, THE Database and the Storage policies SHALL deny every user except the owner read access to its images immediately, including owners of Favorite_Copies, and SHALL make the images accessible again under the access rules of criterion 21.2 if the pin becomes public again (D-42).

### Requirement 22: Account deletion

**User Story:** As a user, I want to delete my account and all my content, so that I control my data.

*Source: Baseline 3.7, 6.8, 8 (F-verification), 11; Owner decisions D-4, D-11 and D-31.*

#### Acceptance Criteria

1. WHEN a user requests account deletion, THE Platform SHALL require a password verification not older than 300 seconds, enforced on the server (the format of the verification claim is pending verification, see PV-2).
2. IF the password verification is missing or older than 300 seconds, THEN THE Platform SHALL reject the request with the error code `reauthentication_required`.
3. WHEN account deletion starts, THE Database SHALL in one transaction record the deletion request time, remove all images uploaded by the user from all pins via Total_Removal, delete the user's pins and Favorite_Copies, purge the user's activity log and clear the user's reporter and admin references.
4. WHEN a Normal_Pin of the user is deleted by account deletion, THE Database SHALL keep its `pin_registry` row with `deleted_at` set and `owner_id` cleared.
5. WHEN account deletion has deleted the pins, THE Platform SHALL delete the auth user, which removes the profile, settings and design.
6. WHEN an account is deleted, THE Platform SHALL delete all Notifications of that user.
7. IF deleting the auth user fails, THEN THE Platform SHALL retry for accounts with a recorded deletion request through a scheduled job.
8. WHEN an account is deleted, THE Platform SHALL keep necessary moderation history with data minimisation.
9. WHEN an account is deleted, THE Platform SHALL keep the remaining place data of other users' Favorite_Copies that referenced the deleted user's photos.
10. THE Platform SHALL complete a documented GDPR review as a separate task before public launch with real users' personal data, covering personal data, Favorite_Copies retained after the original owner deletes content or the account, image handling, account deletion and relevant retention periods.
11. THE Platform SHALL keep the current solution until that review says otherwise and SHALL NOT let the review block local development.
12. THE Platform SHALL complete safe account deletion before Fiskekartan opens to real users in a public service (D-45), so that the user's own pins and private data follow the deletion rules, no image file stays publicly reachable, no image stays ctive after the owner account is gone and remaining Favorite_Copies and technical references follow D-41 to D-44 and the data-protection requirements.
13. THE Platform SHALL exempt local development accounts and a bounded test demo from criterion 22.12 until public launch.
14. WHEN a Normal_Pin is deleted by account deletion, THE Database SHALL clear owner_id in its pin_registry row and SHALL purge the row under the rules of Requirement 16.12 (D-43).

### Requirement 23: Reports

**User Story:** As a user or visitor, I want to report illegal content and privacy problems, so that harmful content can be reviewed and removed.

*Source: Baseline 3.13, 4.5, 6.11; Owner decisions D-10, D-22 and D-35.*

#### Acceptance Criteria

1. WHEN a logged-in user submits a report, THE Moderation_Service SHALL accept the reasons `illegal`, `privacy`, `spam`, `inaccurate`, `inappropriate` and `other`.
2. WHEN a Guest submits a report, THE Moderation_Service SHALL accept only the reasons `illegal` and `privacy` and SHALL require a contact email address.
3. WHEN a Guest submits a report, THE Moderation_Service SHALL verify the Cloudflare Turnstile token on the server before accepting the report.
4. THE Moderation_Service SHALL accept each Turnstile verification ticket for one report only and only within 10 minutes after issue, and SHALL reject a report that presents an already used or expired ticket.
5. THE Moderation_Service SHALL require each report to reference a pin or an image and SHALL accept a description of at most 1000 characters.
6. THE Moderation_Service SHALL set the status of a new report to `open`.
7. THE Moderation_Service SHALL accept reports about images and pins from people who are not the uploader, including privacy deletion requests, through the same report flow.
8. THE Moderation_Service SHALL not hide or delete content automatically because of a report.
9. WHEN a report is submitted, THE Web_Client SHALL show the reporter, whether user or Guest, a clear immediate confirmation that the report was received.
10. WHEN a report is closed, THE Platform SHALL give the reporter no further feedback.
11. WHEN a report is closed, THE Platform SHALL delete the guest contact email address 30 days later and keep the moderation history without it.
12. IF an IP address has already submitted 5 guest reports within the last 60 minutes or 20 guest reports within a rolling 24 hours, THEN THE Moderation_Service SHALL reject a further guest report from that IP address (error code as specified in design.md).
13. THE Moderation_Service SHALL represent IP addresses only as salted hashes and SHALL store no IP address in plain form.
14. THE Moderation_Service SHALL delete the rows that hold these IP hashes 24 hours after their creation.
15. THE Moderation_Service SHALL NOT apply these IP limits to logged-in users.
16. WHEN 90 days have passed since a report was closed, THE scheduled cleanup job SHALL delete that report (D-44, preliminary), and THE Platform SHALL never delete an open report automatically.

### Requirement 24: Administrator role and moderation actions

**User Story:** As an administrator, I want to review reports and remove content under strong authentication, so that moderation is accountable and safe.

*Source: Baseline 3.13, 3.14, 4.5, 5.1, 6.10; Owner decisions D-13 and D-14 (cross-reference only).*

#### Acceptance Criteria

1. THE Platform SHALL provide a single role `admin`, granted only through a protected administrative process by the project owner.
2. THE Platform SHALL provide no function by which any user can grant admin rights.
3. WHEN an admin function is called, THE Database SHALL require a row in `admin_users` and an MFA_Session.
4. IF an admin function is called by a user, an Admin without MFA_Session or `anon`, THEN THE Database SHALL reject the call.
5. WHEN an Admin dismisses a report, THE Moderation_Service SHALL set the report status to `dismissed` and log the action with a reason.
6. WHEN an Admin decides a removal or another action on a report, THE Moderation_Service SHALL set the report status to `actioned` and log the action.
7. WHEN an Admin removes a pin for a serious violation, THE Moderation_Service SHALL log the action, delete the original and all Favorite_Copies, retire all images uploaded to the original through Total_Removal and set `admin_removed_at`.
8. WHEN an Admin removes content, THE Platform SHALL leave images uploaded by copy owners to their own copies to become unreferenced when those copies are deleted and be cleaned normally.
9. THE Moderation_Service SHALL log each administrator decision in `moderation_actions` with a minimal target snapshot and a mandatory reason.
10. THE Database SHALL keep moderation logs after the target content is deleted and SHALL never update or delete those logs.
11. THE Database SHALL allow only Admins to read reports and moderation logs, through RPCs.
12. WHEN an Admin removes a pin, removes an image or dismisses a report, THE Moderation_Service SHALL create Notifications only as specified in Requirement 30, and the rules of this requirement remain unchanged.
13. THE Database SHALL delete the minimised data of a moderation log entry at the latest 12 months after its creation (D-44, preliminary, subject to the review in Requirement 22.10), and SHALL never delete an entry that belongs to an open case. Moderation logs remain protected against unauthorised change or manipulation; this deletion is a narrow exception usable only by the controlled, scheduled purge after the decided retention period (D-44), with regard to any legal obligation to retain longer, and is not a general exception to the log's immutability (Requirement 2.18 still rejects any other update or delete).

### Requirement 25: Bulk privatisation of pins in restricted areas

**User Story:** As an administrator, I want to make selected public pins in a new restricted area private in one logged action, so that restricted areas can be enforced on existing pins.

*Source: Baseline 3.12, 6.9; Owner decision D-15 (cross-reference only).*

#### Acceptance Criteria

1. WHEN an Admin lists public pins of a Restricted_Area, THE Moderation_Service SHALL return pages of at most 500 pins.
2. WHEN an Admin submits a bulk privatisation, THE Moderation_Service SHALL accept at most 500 pin ids per call.
3. WHEN an Admin submits a bulk privatisation, THE Moderation_Service SHALL re-verify on the server that each pin is a public Normal_Pin inside the zone, skip other pins and report the skipped pins.
4. WHEN an Admin submits a bulk privatisation, THE Moderation_Service SHALL write one `moderation_actions` row of type `bulk_privatize` and one item row per pin with the previous visibility.
5. WHEN pins are privatised in bulk, THE Moderation_Service SHALL leave Favorite_Copies and favourite counters unchanged and SHALL not consume owner quota.
6. WHEN a large area needs several batches, THE Moderation_Service SHALL link the batches with a shared `batch_group_id`.
7. THE Moderation_Service SHALL provide no undo function for bulk privatisation in v1.
8. WHEN an owner tries to republish a privatised pin inside the Restricted_Area, THE Database SHALL reject the publication with the error code `restricted_area`.
9. WHEN pins are privatised in bulk, THE Moderation_Service SHALL notify affected owners as specified in Requirement 30, treating all batches that share one `batch_group_id` as one Logical_Admin_Action.

### Requirement 26: Popularity and map zones

**User Story:** As a user, I want the map overview to show the most popular spots per area without clutter, so that I can find good fishing spots at any zoom level.

*Source: Baseline 3.11, 6.12; Owner decisions D-25, D-27 and D-28.*

#### Acceptance Criteria

1. THE Platform SHALL define Popularity as the number of active unique Favorite_Copies of a public Normal_Pin.
2. THE Platform SHALL set the Popularity of private pins and Favorite_Copies to 0 for ranking.
3. THE Pin_Renderer SHALL show no flame for Popularity 0–4, a small orange flame for 5–24, a stronger orange flame for 25–99 and a blue flame for 100 or more.
4. THE Map_Zone_Service SHALL limit the representative pins visible on the map at the same time to 20.
5. THE Map_Zone_Service SHALL prioritise representative pins by descending Popularity.
6. THE Map_Zone_Service SHALL break ties between pins of equal Popularity by ascending `pin_id`.
7. WHEN the user zooms in, THE Map_Zone_Service SHALL make the map area represented by one representative pin smaller.
8. WHEN a logged-in user with a verified email address starts a visit, THE Web_Client SHALL enable all pin categories that the user may see: public pins, own private pins and own favourites (Favorite_Copies and Self_Favorites).
9. THE Web_Client SHALL let the user combine the pin category filters freely, and THE Map_Zone_Service SHALL include only the categories enabled in the current filter selection.
10. THE Map_Zone_Service SHALL return only pins that the requester may see, and for a Guest only public Normal_Pins.
11. THE Map_Zone_Service SHALL aggregate species per represented area from public Normal_Pins only.
12. THE Map_Zone_Service SHALL NOT use traditional distance-based clustering.
13. WHEN a Favorite_Copy and its public original are both in the result, THE Map_Zone_Service SHALL return both, as an accepted v1 effect.
14. THE Database SHALL allow `anon` to call the map-zone function (working name `get_map_zones`).
15. THE Platform SHALL fix the selection method (database-side, viewport-based or hybrid) only after the owner has chosen it based on the results of spike Z1 (Requirement 28).
16. THE Platform SHALL NOT replace the method chosen after Z1 by another geographic or visual algorithm without the owner's approval.
17. WHILE the map zoom is below `PROJECTION_TRANSITION_END` (Globe_Mode, currently zoom below 7), THE Web_Client SHALL NOT request map representatives.

### Requirement 27: 3D pins on the map

**User Story:** As a user, I want real 3D pins on the map, so that the map matches the game-inspired visual identity.

*Source: Baseline 1, 3.16, 8 (S1); Owner decisions D-28, D-30 and D-33.*

#### Acceptance Criteria

1. THE Web_Client SHALL render pins on the map as real 3D pins using the shared Pin_Renderer.
2. THE Web_Client SHALL disable user-controlled map tilt in v1.
3. THE Platform SHALL preserve the existing globe, the globe-to-map transition, the map styles and the MapLibre GL JS architecture.
4. IF the S1 spike shows that real 3D pins cannot meet the targets in Requirement 28, THEN THE Platform SHALL request the owner's approval before introducing pre-rendered icons, and SHALL NOT use pre-rendered icons as a permanent replacement without that approval.
5. THE Platform SHALL choose the production rendering approach from the S1 results and the owner's earlier decisions, and the approach SHALL account for the padlock and the popularity flames (the MapLibre v6 projection mechanism is pending verification, see PV-4).
6. WHILE the map zoom is greater than or equal to `PROJECTION_TRANSITION_END` (Flat_Map_Mode, currently zoom 7 or higher), THE Web_Client SHALL show the representative pins selected under Requirement 26 that are inside the active map view.
7. WHILE the map zoom is below `PROJECTION_TRANSITION_END` (Globe_Mode, currently zoom below 7), including the back of the globe and the projection transition, THE Web_Client SHALL show no fishing pins.
8. WHEN the user zooms from below `PROJECTION_TRANSITION_END` to `PROJECTION_TRANSITION_END` or above, THE Web_Client SHALL keep all pins hidden until the transition has completed, and then show them.
9. WHEN the user zooms from `PROJECTION_TRANSITION_END` or above to below `PROJECTION_TRANSITION_END`, THE Web_Client SHALL hide all pins.
10. WHEN the map switches between Globe_Mode and Flat_Map_Mode in either direction, THE Web_Client SHALL show or hide pins without visible flicker.
11. WHEN the map moves, the map animates or pin data changes, THE Web_Client SHALL redraw the pins on demand.
12. WHILE the scene is unchanged, THE Web_Client SHALL run no continuous render loop.
13. THE Web_Client SHALL show the padlock for private pins and the flame for popular pins using the same renderer.
14. THE Platform SHALL install Three.js, which is approved for 3D work, only when the relevant implementation step is explicitly started with the owner's permission.
15. THE Web_Client SHALL detect Flat_Map_Mode by comparing the map zoom with the existing constant `PROJECTION_TRANSITION_END` from `src/config/mapConstants.ts`, without a separate fixed zoom number and without changing the world-map-foundation implementation (resolved, see PV-10 and D-33).

### Requirement 28: Technical spikes

**User Story:** As the project owner, I want the main technical risks investigated first, so that dependent work is not built on wrong assumptions.

*Source: Baseline 8, 9, 11; Owner decisions D-27, D-28, D-29, D-30 and D-36.*

#### Acceptance Criteria

1. THE Platform SHALL complete spike S1 (20 real 3D pins) before the shared renderer and the Pin_Creator editor are built.
2. THE S1 spike SHALL compare a MapLibre custom layer with Three.js in the shared WebGL context and a separate Three.js canvas overlay positioned with `map.project()` (the replacement for the removed `map.transform` is pending verification, see PV-4).
3. THE S1 spike SHALL run in isolation in `spikes/3d-pins/`, use synthetic data and not be shipped.
4. THE S1 spike SHALL use at most 9 shared geometries and at most 48 materials.
5. THE S1 spike SHALL cover the scenarios idle, continuous panning, zooming across zoom levels within Flat_Map_Mode, fast zoom reversals, tilt 0 to 60° (spike only), rotation, placement accuracy, and verification that pins are hidden below zoom 7 (Globe_Mode and the projection transition over zoom 5 to 7) and are shown only once the zoom reaches `PROJECTION_TRANSITION_END` (7), without flicker in either direction.
6. THE S1 spike SHALL measure frame rate in Chrome DevTools traces and with an in-page FPS counter, with 4× CPU throttling and on a real phone.
7. THE S1 spike SHALL target about 55–60 FPS mean on desktop, at least 30 FPS on mobile, no visible jumps and a placement error of at most 1 px.
8. WHEN the S1 spike finishes, THE S1 report SHALL state FPS, frame times, draw calls and memory for both approaches together with a recommendation.
9. THE Platform SHALL complete spike E0 before the upload pipeline is built.
10. THE E0 spike SHALL verify server-side decoding and re-encoding of real JPEG, PNG, WebP and iPhone HEIC files to WebP within the local Edge Function limits for CPU, memory and bundle size (pending verification, see PV-1).
11. THE E0 spike SHALL verify the signed upload URL lifetime (pending verification, see PV-3), that the Edge Function wall-clock limit is shorter than the 3-minute processing lease (D-40), and that `upsert: false` prevents overwrites.
12. IF the E0 spike shows that HEIC cannot be processed, THEN THE Platform SHALL report the problem and alternatives and SHALL not change the image requirements without the owner's approval.
13. THE Platform SHALL verify the format of the `amr` claim in the local Supabase version before account deletion relies on it (pending verification, see PV-2).
14. THE Platform SHALL install Three.js for spike S1 only when S1 is explicitly started with the owner's permission.
15. IF a spike or verification shows that an architecture or product requirement must change, THEN THE Platform SHALL report this to the owner before any change is made.
16. THE Platform SHALL complete spike Z1 (map-zone selection comparison) before the map-zone selection method is implemented, and Z1 SHALL run in isolation with synthetic data and not be shipped.
17. THE Z1 spike SHALL evaluate candidate A: geographic zone selection in the Database (Baseline 6.12), where the cell formula is a test value only.
18. THE Z1 spike SHALL evaluate candidate B: viewport-based selection, where the visible flat map area is divided into 20 screen cells adapted to viewport width, height and aspect ratio (for example 16:9 desktop and portrait mobile), pin coordinates are projected to screen positions and each cell picks the most popular permitted pin.
19. THE Z1 spike SHALL evaluate candidate C: a hybrid in which the Database returns a limited, geographically spread candidate set and the Web_Client projects the candidates and distributes them over 20 viewport cells, with the candidate count not limited to 20 where that harms distribution and treated as an optimisation question for the test.
20. THE Z1 spike SHALL test the three candidates under equal conditions with the same synthetic test data in these scenarios: dense areas, sparse areas, various zoom levels, various screen sizes and aspect ratios, panning, fast zoom, mixtures of public, private and favourite pins, and larger data volumes for scalability.
21. THE Z1 spike SHALL evaluate response time from the Database to visible pins, Database load, data transfer, visual distribution on screen, stability (flicker and jumps while panning and zooming), correct Popularity priority, scalability and implementation complexity.
22. THE Z1 spike SHALL apply the existing permission and filter rules of Requirement 26 to all three candidates.
23. THE Platform SHALL NOT run spike Z1 before the owner has approved the tasks.
24. WHEN the Z1 results are presented, THE Platform SHALL choose the final method together with the owner, balancing performance, visual quality, stability and scalability and not only the lowest execution time.
25. THE Platform SHALL NOT replace the method chosen after Z1 by another geographic or visual algorithm without the owner's approval.
26. THE Z1 spike SHALL use synthetic data sets of 1,000, 10,000 and 100,000 pins, MAY additionally run a 1,000,000-pin test to examine database scalability, and SHALL cover the zoom levels 7, 9, 11, 14, 16 and 18 and a fast zoom from 7 to 18 and back to 7.

### Requirement 29: Concurrency and verification guarantees

**User Story:** As the project owner, I want proven behaviour under concurrent use and adversarial requests, so that limits and permissions hold in practice.

*Source: Baseline 10; Owner decisions D-11, D-13, D-14, D-15, D-16, D-17, D-18, D-19, D-22 and D-23.*

#### Acceptance Criteria

1. WHEN 20 publish requests from one user run in parallel, THE Pin_Service SHALL accept exactly 10.
2. WHEN 8 upload requests for one pin run in parallel, THE Image_Pipeline SHALL reserve exactly 7 Slots.
3. WHEN a Favorite_Copy with 5 inherited images receives 3 parallel uploads, THE Image_Pipeline SHALL accept exactly 2.
4. WHEN blocking an image and favouriting a pin that references the image run in parallel, THE Platform SHALL never leave a reference to the blocked image.
5. WHEN activation of an image and "Delete image everywhere" or pin deletion run in parallel, THE Platform SHALL never leave a mixed state or an orphan file after the final pass.
6. WHEN favouriting and deleting the same Original_Pin run in parallel, THE Pin_Service SHALL serialise the two operations.
7. THE Platform SHALL run pgTAP tests with simulated users covering the permission matrix, including Notifications, for `anon`, owner, other user, recipient, Admin with MFA_Session and Admin without MFA_Session.
8. THE Platform SHALL run meta-tests verifying that every SECURITY DEFINER function has an empty `search_path`, that function privileges for `anon` and `authenticated` match the allow-list exactly, that row-level security is enabled on every table and that `favorite_count` equals the real count.
9. THE Platform SHALL run property-based tests for Pin_Design validation using generated valid designs and single invalid changes.
10. THE Platform SHALL run component tests against a mocked Supabase client.
11. THE Platform SHALL verify that each affected user receives at most one Notification per Logical_Admin_Action, including a bulk privatisation executed in several batches and a pin removal whose consequent image removals affect the same user.
12. THE Platform SHALL verify that a bulk-privatisation Notification states a pin count equal to the number of pins actually privatised for that owner across all batches of the Logical_Admin_Action.
13. WHEN `admin_remove_pin` runs, THE Platform SHALL verify that the original owner (if the account exists) and every owner of a deleted Favorite_Copy receive a Notification and that no reporter identity appears in any Notification.
14. WHEN an Admin removes an image, THE Platform SHALL verify that only the uploader (if the account exists) receives a Notification.
15. THE Platform SHALL verify that removing an image from one's own gallery, "Delete image everywhere", deleting own pins, account deletion and report dismissal create no Notification.
16. THE Platform SHALL verify that a Notification marked as read is deleted by the cleanup job 30 days after the first read, and that reading it again does not extend that period.
17. THE Platform SHALL verify that only the recipient can read a Notification and that deleting Notifications leaves moderation logs unchanged.
18. THE Platform SHALL verify with `anon` and with another user that, for a user without public pins, the Visitable_Profile mechanism returns only the username and the personal Pin_Design, and that email, private pins, Favorite_Copies, private notes and settings cannot be read through the mechanism or by direct access to the underlying tables, including a test that a view does not bypass row-level security.
19. THE Platform SHALL verify that no function or view lists or enumerates all accounts.
20. THE Platform SHALL verify the guest-report rules: server-side Turnstile verification, single use and 10-minute expiry of each ticket, the limits of 5 per hour and 20 per rolling 24 hours per IP, storage of IP hashes only, deletion of those rows after 24 hours, and no IP limit for logged-in users.
21. THE Platform SHALL verify that the storage-alert overview and the mark-as-reviewed function reject `anon`, users and Admins without an MFA_Session, and that marking an alert as reviewed leaves the fault unresolved and deletes no file.
22. THE Platform SHALL verify that a pin-removal Notification contains only a snapshot of at most 80 characters of a pin name owned by the recipient, that the snapshot is readable only by the recipient, and that a Notification without an available name is generic.
23. THE Platform SHALL verify, if Supabase Auth allows it, that an email change is rejected for direct Auth API calls.

### Requirement 30: In-app moderation notifications

**User Story:** As a content owner, I want to be told in the app when an administrator removes or privatises my content, so that I understand what happened without receiving repeated messages.

*Source: Owner decisions D-11, D-13, D-14, D-15, D-16 and D-18. This requirement EXTENDS the Baseline; the data structure is specified in the design (see PV-7 and PV-8) and needs owner approval as a baseline extension.*

#### Acceptance Criteria

1. THE Database SHALL create Notifications only through authorised server-side admin moderation functions and SHALL reject every direct API insert.
2. WHEN an Admin removes a pin through `admin_remove_pin`, THE Moderation_Service SHALL create one Notification for the owner of the original pin, if that owner account still exists, and one Notification for the owner of each Favorite_Copy deleted by that action.
3. THE Moderation_Service SHALL determine all recipients of a pin removal before the pins, Favorite_Copies and image references of that action are deleted.
4. THE Moderation_Service SHALL word the Notification for a Favorite_Copy owner so that it briefly explains that the saved fishing spot was removed by an administrative action.
5. WHEN an Admin removes an image, THE Moderation_Service SHALL create one Notification for the uploader recorded in `images.uploader_id` and for no other user.
6. IF the uploader of a removed image no longer exists, THEN THE Moderation_Service SHALL create no Notification for that image removal.
7. WHEN an Admin removes a pin and the image removals caused by that pin removal affect the same user, THE Moderation_Service SHALL create only the pin-removal Notification for that user and no separate image Notification.
8. WHEN an Admin privatises pins in bulk, THE Moderation_Service SHALL create one Notification per affected owner for the whole Logical_Admin_Action, stating the number of affected pins and a short explanation (for example "12 of your fishing spots have been made private due to new restrictions in the area.").
9. THE Moderation_Service SHALL create no per-pin Notification for bulk privatisation and no additional Notification because the action runs in several batches.
10. THE Moderation_Service SHALL treat all bulk-privatisation batches that share one `batch_group_id` as one Logical_Admin_Action while keeping one `moderation_actions` row per batch, one item row per pin and the `batch_group_id` unchanged.
11. THE Database SHALL link every Notification to the moderation action or shared action identifier of its Logical_Admin_Action and SHALL allow at most one Notification per recipient per Logical_Admin_Action.
12. WHEN an action runs in a single transaction, THE Moderation_Service SHALL create its Notifications in the same transaction as the moderation action and its log entry.
13. WHEN a bulk-privatisation batch runs, THE Moderation_Service SHALL create or update the single Notification of each affected owner for that Logical_Admin_Action in the same transaction as the batch, so that the stated pin count equals the number of pins actually privatised for that owner.
14. THE Moderation_Service SHALL log every action that creates a Notification in the moderation log required by Requirement 24.
15. THE Notification SHALL explain what happened and why, to the extent appropriate and safe.
16. THE Notification SHALL reveal no reporter identity, no contact details and no data of other users.
17. WHEN a user removes an image from the user's own gallery, chooses "Delete image everywhere", deletes own pins or deletes the account, THE Platform SHALL create no administrative Notification.
18. WHEN an Admin dismisses a report, THE Moderation_Service SHALL create no Notification.
19. THE Database SHALL allow only the recipient to read the recipient's Notifications.
20. WHEN a recipient marks a Notification as read, THE Database SHALL record the time of the first read through the mark-as-read function.
21. WHEN a recipient reads or opens an already read Notification again, THE Database SHALL leave the recorded first-read time unchanged.
22. THE Database SHALL reject creation, alteration and deletion of Notifications by users and Guests, except marking the recipient's own Notification as read.
23. THE Platform SHALL keep an unread Notification until the recipient marks it as read.
24. WHEN 30 days have passed since the first-read time of a Notification, THE scheduled cleanup job SHALL delete that Notification.
25. WHEN Notifications are deleted by the cleanup job or by account deletion, THE Database SHALL leave the moderation log unchanged.
26. WHEN an account is deleted, THE Platform SHALL delete all Notifications of that user (see Requirement 22.6).
27. THE Platform SHALL provide no email, no push notification and no advanced messaging system in v1.
28. WHEN the Moderation_Service creates a pin-removal Notification, THE Moderation_Service SHALL store in it a snapshot of the pin name of at most 80 characters, taken before the pin is deleted.
29. THE Moderation_Service SHALL take the snapshot for the owner of the original from the original pin and for the owner of a Favorite_Copy from the recipient's own copy, so that no Notification contains the name of a pin owned by another user.
30. THE Web_Client SHALL render the pin-name snapshot as plain text and never as HTML.
31. THE Database SHALL make the pin-name snapshot readable only by the recipient of the Notification.
32. IF no pin name is available for a recipient, THEN THE Moderation_Service SHALL create a generic Notification without a pin name.
33. THE Moderation_Service SHALL word bulk-privatisation Notifications as summaries of pin count and reason, without lists of pin names.
34. THE Platform SHALL apply the retention and account-deletion rules of criteria 23 to 26 unchanged to the pin-name snapshot.
### Requirement 31: Pin popup

**User Story:** As an angler, I want a clear pin preview and a full pin popup that opens the same way everywhere, so that I can read a spot's details, see its photos and fish, and (as owner) manage it, and so that the design can be restyled later without breaking these functions.

#### Acceptance Criteria

1. WHEN a user opens a pin, THE Pin_Popup SHALL show the animated personal 3D pin of the pin owner on the left, and the pin name, description, permit status and creator name on the right.
2. WHILE the viewer is the owner of the pin, THE Pin_Popup SHALL show the private note, including on public pins.
3. WHILE the viewer is not the owner of the pin, THE Pin_Popup SHALL omit the private note from the rendered output.
4. THE Pin_Popup SHALL show the pin's images in a gallery strip below the text, with at most seven images, and SHALL open a larger view of all images on selection.
5. THE Pin_Popup SHALL show the pin's fish species in a separate fish section at the bottom as clickable fish cards.
6. WHEN a user selects a fish card, THE Pin_Popup SHALL switch the same panel to the species information and SHALL show a back button that returns to the pin view.
7. WHILE the pin is public, THE Pin_Popup SHALL show the favourite count at the top right.
8. WHEN a pointer user hovers a pin on desktop, THE Web_Client SHALL show a small preview, and WHEN the user clicks the pin, THE Web_Client SHALL open the Pin_Popup.
9. WHEN a touch user taps a pin on mobile, THE Web_Client SHALL show the small preview, and WHEN the user taps the preview, THE Web_Client SHALL open the Pin_Popup.
10. WHEN a user taps outside the small preview, THE Web_Client SHALL close the preview, and WHEN a user selects the X of the Pin_Popup, THE Web_Client SHALL close the popup.
11. WHILE the viewport is in mobile landscape orientation, THE Pin_Popup SHALL keep all content reachable and the X control usable.
12. THE Pin_Popup SHALL be one reusable panel opened from the map, profiles and favourite lists without a per-view implementation (D-48).
13. THE Pin_Popup SHALL keep presentation components free of data loading, permission checks and business logic, and SHALL receive plain props from one data and logic module (D-48).
14. THE Pin_Popup SHALL define proportions, colours, typography, animations and buttons in one stylesheet based on CSS custom properties, so that a redesign changes no core function (D-48).
15. THE Pin_Popup SHALL keep editing, deletion, image gallery, species, favouriting, navigation and access control working after a visual redesign (D-48).
16. THE Platform SHALL provide a README in the pin popup folder that names the presentation files, the logic files and the dependencies a redesign must respect (D-48).
17. THE Pin_Popup SHALL show only controls that work, SHALL NOT show clickable placeholder controls, and SHALL keep unimplemented controls out of the UI behind documented integration points (D-48).
18. WHILE the viewer is the owner of the pin, THE Pin_Popup SHALL show the edit control (pencil, top right) and the delete control (bin, bottom right).
19. WHILE the viewer is not the owner of the pin, THE Pin_Popup SHALL omit the edit and delete controls.
20. WHEN the owner selects the delete control, THE Pin_Popup SHALL ask for explicit confirmation stating that the pin and its images are removed permanently, and SHALL call `delete_own_pin` only after the owner confirms (D-41, 9.14).

## Known Limitations

1. **Free storage capacity:** About 1 GB of free storage holds roughly 476 fully illustrated pins (7 images of about 300 kB, 2.1 MB per pin), or about 488 if 1 GB equals 1024 MB, before other storage and margins (Baseline 11). A sustainable storage strategy must be evaluated before public launch. No limits or purchases are decided now.
2. **Signed URLs and caches:** Issued signed URLs and cached copies may stay usable for about 10 minutes after an image is blocked. Browser caches and screenshots cannot be revoked (Baseline 5.4; Requirement 21.7).
3. **Raw uploads:** Raw uploads consume up to 10 MB of storage each until the raw file is cleaned up (Baseline 11).

## Pending Verification / Design Decisions

- **PV-1 HEIC feasibility (spike E0, updated by D-39):** HEIC is now decoded in the browser (Requirements 17.1, 17.16, 28.10, 28.12). Still pending the owner's real iPhone photos: a 12 MP tiled HEIC in Safari and Chrome; `irot` and `imir` orientation; Display P3 and 10-bit/HDR (gain maps) mapped to sRGB without clipped or washed-out colours; Live Photo and burst files; EXIF and GPS absent in the server output. HEIC support is not complete until these are verified.
- **PV-2 `amr` claim format (F-verification):** The format of the authentication-method claim used for the 300-second re-authentication check is unverified (Requirements 22.1, 28.13).
- **PV-3 Signed upload URL lifetime (spike E0):** The assumed lifetime of about 2 hours is unverified (Requirement 28.11).
- **PV-4 MapLibre v6 projection data (spike S1):** The replacement for the removed `map.transform` in custom layers must be verified (Requirements 27.5, 28.2).
- **PV-5 Guest report IP rate limit (RESOLVED by D-22):** The limits are now fixed in Requirement 23.12 to 23.15. No design decision remains.
- **PV-6 `profiles.avatar_path` (RESOLVED by D-24):** The column is removed from the planned schema (Requirement 4.11).
- **PV-7 Notification storage design:** The table, columns, functions and cleanup job for Notifications, including the pin-name snapshot (D-18), are specified in the design and require owner approval as a baseline extension. The design must show how the rule "at most one Notification per recipient per Logical_Admin_Action" is enforced (for example a uniqueness rule on recipient and action identifier) and how the pin count of a multi-batch bulk privatisation is updated atomically with each batch (Requirements 30.1, 30.11, 30.13, 30.24, 30.28; Owner decisions D-11, D-14, D-15, D-16, D-18).
- **PV-8 Bulk-privatisation Notification already read:** If a recipient has already marked the Notification of a Logical_Admin_Action as read before a later batch of the same action adds pins, the design must decide how the Notification behaves (for example whether it returns to unread and whether the 30-day period restarts) while keeping at most one Notification per Logical_Admin_Action and an accurate count. If this needs a change to the rules in D-15 or D-16, owner approval is required (Requirements 30.8, 30.13, 30.21, 30.24).
- **PV-9 Blocking email change in Supabase Auth (implementation step A, D-23):** It is unverified whether Supabase Auth can block email change for direct API calls. If it cannot, the problem is reported and the project waits for an owner decision (Requirements 3.9, 3.11, 3.12).
- **PV-10 Detecting completion of the globe-to-flat transition (RESOLVED by D-33):** The Web_Client detects Flat_Map_Mode by `zoom >= PROJECTION_TRANSITION_END` (currently 7) using the existing constant, without changing the world-map-foundation implementation (Requirement 27.15). Still to verify in spike S1: that the rendered projection is fully mercator at zoom 7 with no frame lag between the `zoom` event and the rendered frame (Requirement 28.5).
- **PV-11 Outcome of spike Z1 (D-27):** The map-zone selection method, and therefore the interface, name and location (Database function, client code or both) of the map-zone function, is open until the owner chooses after Z1. The allow-list wording in Requirements 2.10 and 26.14 (`get_map_zones`) is a working name and is revisited after Z1 (Requirements 26.14 to 26.16, 28.16 to 28.25).
- **PV-12 Storage alert records (D-19):** The storage and data structure of Storage_Alerts and the admin overview are specified in the design and require owner approval as a baseline extension (Requirements 20.13 to 20.19).
- **PV-14 Server processing at the maximum dimension (spike E0, D-39; DECIDED by D-40):** E0 measured 2048 x 2048 images with production-like lazy codec loading: 59 of 61 requests succeeded. The 2 failures (status 546, `WORKER_LIMIT`) were each the first request on a fresh worker (one at 2048 px and one at 1920 px). Requests took 1.1 to 1.8 s against a hosted CPU limit of 2 s that is not enforced locally. A worker killed by the limit leaves the image `pending` with a valid lease (10 minutes at the time of the measurement, now 3 minutes under D-40), so a retry receives `processing_in_progress` until the lease expires. Status: decided by D-40 (2048 px limit kept, 3-minute lease, at most one automatic retry; Requirements 17.5, 17.7, 17.18 to 17.20 and 17.23 to 17.28). Remaining open item: cloud CPU and memory verification before publishing, because local processing times do not prove that the hosted 2 s CPU limit is met. Real-iPhone HEIC verification (PV-1) also remains open.
- **PV-13 Remaining verifications (D-29):** PV-1 to PV-4 stay open. IF the results require a change to the architecture or product requirements, THEN the change is reported to the owner before it is made (Requirement 28.15).

## Open Questions

1. **Baseline not updated (DECIDED by D-38):** `architecture-baseline.md` stays unchanged as the original approved baseline, and this document and design.md record all deviations. The following owner decisions differ from or extend it: D-17 (public profile design readable without a public pin, Baseline 5.2), D-24 (`profiles.avatar_path` removed, Baseline 4.4), D-27 (map-zone algorithm not fixed, Baseline 3.11 and 6.12), D-28 (no pins in Globe_Mode, Baseline 8 S1 back-of-globe check), D-19 and D-18 (new admin storage overview and notification pin names, extensions).
2. **Error code for rejected guest reports (RESOLVED by design.md):** the IP limit uses the existing `quota_exceeded`, and missing, used, expired tickets and failed Turnstile verification use the approved `invalid_ticket` (design.md, "Guest Report Tickets" and "Error Handling").
