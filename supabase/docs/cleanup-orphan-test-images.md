# Cleanup plan: orphan test images and registry rows (local DB)

**NOT EXECUTED — requires owner approval.** Findings come from read-only SELECTs on the local DB (2026-11-21, after the test fix in section 7 was verified).
Owner: `ad_the_kingman@hotmail.com`, `auth.users.id = 7c76b84f-17a2-40ba-91a5-e0cec11af1c2` (the only user).

Nothing here has to be executed for the app or the tests to work. The debris is harmless now that the tests no longer create more (section 7). Section 2 lists the choices that need the owner's decision.

## 1. Findings

Counts in this document are the current ones. They are higher than in the first version of this plan (500 images / 179 queue rows), because two test files (`imageLimit`, `favorites`) were run once each to measure the debris they leave (+100 images, +28 queue rows, +62 registry rows). The totals did not change after the fix.

| Table | Total | Candidates | Notes |
|---|---|---|---|
| `images` | 600 | **600** (all `uploader_id is null`) | pending 225, active 168, deleted 207 |
| `pin_images` | 0 | 0 | No row references any image |
| `storage_deletion_queue` | 207 | **207** | all `image_purge`, all done (`done_at` set), 0 open |
| `storage_alerts` | 0 | 0 | |
| `pin_registry` | 385 | **270** (see below) | 380 have `owner_id is null` and no row in `pins`. 270 of those are referenced by a candidate image. The other **110 have no image and are excluded** |
| `storage.objects` (`pin-images`, `uploads-raw`) | 0 | 0 | No object belongs to any image |

Owner-safety checks (all by SELECT):
- 0 images have an uploader. All 600 point (`uploaded_to_pin_id`) at a registry row with `owner_id is null`. 0 point at an existing `pins` row or an owner-registry row.
- The 5 `pin_registry` rows with an owner are exactly the 5 owner pins. They are not candidates. `user_pin_designs` (1 row), `pin_species` (4 rows), `pins` (5 rows) and `auth.users` (1 row) are not touched by any statement below.
- `pin_registry` has no triggers. No `pins.pin_id` or `pins.original_pin_id` references a candidate row (enforced again by the FKs, which stay on).

Foreign keys that matter: `storage_deletion_queue.image_id → images` (NO ACTION), `pin_images.image_id → images` (CASCADE), `storage_alerts.image_id → images` / `job_id → queue` (SET NULL), `images.uploaded_to_pin_id → pin_registry` (NO ACTION), `pins.pin_id` / `pins.original_pin_id → pin_registry` (NO ACTION). Order: queue → images → registry.

## 2. Design intent and decisions for the owner

What the design says (accounts-and-pins requirements):
- **Images** (Req 19.2): "keep image rows permanently with status `deleted` as a tombstone". The trigger `images_forward_only` blocks every DELETE (also for `service_role`). No application function can remove an `images` row. The permission-checked functions (`retire_image`, `delete_image_everywhere`, `delete_own_pin`, the deletion worker's `image_purge`) only move a row to `blocked` / `unreferenced` / `deleted`. They cannot reach "no row".
- **pin_registry** (Req 14.6, 14.7, 22.4): "never delete rows in `pin_registry`"; rows stay as tombstones after pin deletion (`deleted_at` set) and after account deletion (`owner_id` cleared). The 380 candidate rows are exactly such tombstones from deleted test users.
- **storage_deletion_queue**: no requirement or scheduled job covers retention of completed rows (the job list in design.md has none for the queue). Done rows are operational history only. Requirement 20.9 only needs them to be completed so a later job for the same image/type is allowed.

So in production none of these three tables is ever cleaned. Deleting test rows is a local-development-only operation and needs the trigger bypass. The design gives no reason to keep the test rows: they are not real data, no user ever referenced them.

Decisions (the recommendation is marked):

| # | Question | Option A | Option B |
|---|---|---|---|
| 1 | The 207 done queue rows | **Delete (recommended if anything is deleted).** No requirement keeps them, no FK blocks it, trigger is not involved | Keep as history |
| 2 | The 600 images and the 270 image-referenced registry rows | Delete (needs the single-trigger bypass in section 5) | **Keep (recommended).** Harmless now: every test removes only its own rows, nothing reads them (no `pin_images`, no files, no owner link). Zero risk to owner data, no need to touch an append-only table, and they match the "never delete" design |
| 3 | The 110 registry rows without images | Excluded in this plan (by owner request) | Could be removed with a separate statement, not provided |

Possible combinations: *do nothing* (recommended), *only option 1A* (removes 207 rows, only the queue is affected), or *1A + 2A* (full cleanup). Only 2A needs the trigger bypass.

## 3. Mechanism: one named trigger instead of replica mode

`set local session_replication_role = replica` disables **every** non-`ALWAYS` trigger of the session: the user triggers (`images_forward_only`, `pin_images_rules`, `pins_*`) **and the internal RI triggers**, so no foreign key is checked and a wrong delete order silently leaves dangling references. The owner does not want that.

Used instead (verified on the local DB, including a rollback leaving the trigger enabled):
```sql
alter table public.images disable trigger images_forward_only;  -- only this trigger
delete from public.images where ...;                             -- foreign keys are still checked
alter table public.images enable trigger images_forward_only;
```
- Disables exactly one trigger on one table. All FK checks, `pin_images_rules`, `pins_*` and RLS/grants stay as they are.
- `ALTER TABLE` takes an ACCESS EXCLUSIVE lock held until commit, so no other session can see the trigger disabled. If anything fails, the transaction rolls back, including the disable. It needs the table owner (`postgres`, which owns `images`); no superuser is required.
- Because FKs stay on, a wrong order fails with an FK error instead of corrupting data.

## 4. Backup (schema copy in the same DB, plus a file dump)

```sql
create schema cleanup_backup;
create table cleanup_backup.images as select * from public.images where uploader_id is null;
create table cleanup_backup.storage_deletion_queue as
  select * from public.storage_deletion_queue where image_id in (select image_id from cleanup_backup.images);
create table cleanup_backup.pin_registry as
  select r.* from public.pin_registry r
  where r.owner_id is null
    and not exists (select 1 from public.pins p where p.pin_id = r.pin_id)
    and r.pin_id in (select uploaded_to_pin_id from cleanup_backup.images);
```
File dump (survives `supabase db reset`; keep it out of Git):
```powershell
docker exec supabase_db_Fishingproject pg_dump -U postgres -d postgres --data-only --schema=cleanup_backup > supabase/.cleanup-backup.sql
```
Restore (only if needed; FKs stay on, so insert registry first, then images, then queue; no trigger change is needed because `images_forward_only` fires only on UPDATE/DELETE):
```sql
begin;
insert into public.pin_registry select * from cleanup_backup.pin_registry;
insert into public.images select * from cleanup_backup.images;
insert into public.storage_deletion_queue select * from cleanup_backup.storage_deletion_queue;
commit;
```
Drop the backup later with `drop schema cleanup_backup cascade;`.

## 5. Dry run, then guarded real run

Run the backup in section 4 first. Both scripts only touch ids in `cleanup_backup`, so rows created later are never affected. Drop the statements of any option the owner declined (1A = queue statement, 2A = the two other deletes).

### Dry run (always rolls back)
```sql
begin;
set local lock_timeout = '15s';
with q as (delete from public.storage_deletion_queue
  where image_id in (select image_id from cleanup_backup.images) returning 1)
select 'queue' t, count(*) from q;           -- expect 207
alter table public.images disable trigger images_forward_only;
with i as (delete from public.images where image_id in (select image_id from cleanup_backup.images) returning 1)
select 'images' t, count(*) from i;          -- expect 600
alter table public.images enable trigger images_forward_only;
with r as (delete from public.pin_registry where pin_id in (select pin_id from cleanup_backup.pin_registry) returning 1)
select 'registry' t, count(*) from r;        -- expect 270
select 'pins' t, count(*) from public.pins;  -- expect 5
select 'registry_left' t, count(*) from public.pin_registry; -- expect 115 (385 - 270; 5 owner + 110 without image)
select tgenabled from pg_trigger where tgname = 'images_forward_only'; -- expect O (re-enabled above)
rollback;
```

### Real run (one transaction, with assertions)
```sql
begin;
set local lock_timeout = '15s';
do $$
declare owner uuid := '7c76b84f-17a2-40ba-91a5-e0cec11af1c2';
begin
  if exists (select 1 from public.images i where i.uploader_id is not null
             and i.image_id in (select image_id from cleanup_backup.images)) then raise exception 'owner image'; end if;
  if exists (select 1 from public.pin_images pi where pi.image_id in (select image_id from cleanup_backup.images)) then raise exception 'referenced by pin_images'; end if;
  if exists (select 1 from public.pins p where p.pin_id in (select pin_id from cleanup_backup.pin_registry)
             or p.original_pin_id in (select pin_id from cleanup_backup.pin_registry)) then raise exception 'registry row in use'; end if;
  if exists (select 1 from public.pin_registry r where r.owner_id is not null
             and r.pin_id in (select pin_id from cleanup_backup.pin_registry)) then raise exception 'owned registry row'; end if;
  if exists (select 1 from public.images i join storage.objects o on o.name in (i.raw_path, i.storage_path)
             where i.image_id in (select image_id from cleanup_backup.images)) then raise exception 'storage object exists'; end if;
  if exists (select 1 from public.storage_deletion_queue where done_at is null) then raise exception 'open purge job'; end if;
  if (select count(*) from cleanup_backup.images) <> 600 then raise exception 'unexpected image count'; end if;
  if (select count(*) from public.pins) <> 5 then raise exception 'unexpected pin count'; end if;
end $$;

delete from public.storage_deletion_queue where image_id in (select image_id from cleanup_backup.images);   -- option 1A

alter table public.images disable trigger images_forward_only;                                              -- option 2A
delete from public.images where image_id in (select image_id from cleanup_backup.images);
alter table public.images enable trigger images_forward_only;
delete from public.pin_registry where pin_id in (select pin_id from cleanup_backup.pin_registry);

do $$ begin
  if (select count(*) from public.pins) <> 5
     or (select count(*) from public.pin_registry where owner_id is not null) <> 5
     or (select tgenabled from pg_trigger where tgname = 'images_forward_only') <> 'O'
     then raise exception 'post-check failed'; end if;
end $$;
commit;   -- use rollback to abort
```
Notes:
- Guard values (600, 207, 270, `open purge job`) are snapshots. If tests that predate the fix are run again, take a new backup and update them.
- Any FK violation (wrong order or an unexpected reference) aborts and rolls back the whole transaction, including the trigger change. `storage_alerts` has 0 rows (its FKs are SET NULL anyway).

## 6. Verification after

```sql
select count(*) from public.images;                 -- 0 with 2A, else 600
select count(*) from public.storage_deletion_queue; -- 0 with 1A, else 207
select count(*) from public.pin_registry;           -- 115 with 2A (5 owner + 110 without image), else 385
select count(*) from public.pins;                   -- 5
select count(*) from public.user_pin_designs;       -- 1
select count(*) from public.pin_species;            -- 4
select count(*) from auth.users;                    -- 1
select tgenabled from pg_trigger where tgname = 'images_forward_only'; -- O
```
Then run `npm run test:db` and `npx supabase test db`; the totals must stay as they are after the cleanup (no new debris). Confirm the owner can open the app and see the 5 pins.

## 7. Root cause and the prevention that is now in place

Measured by running each file once (counts before → after):

| Test file | Debris per run |
|---|---|
| `imageLimit.test.ts` (concurrency scripts) | +70 images, +15 registry rows |
| `favorites.test.ts` (step D concurrency) | +30 images, +28 queue rows, +47 registry rows |
| `imageRaces`, `storage`, `processUpload.integration` | none (already used `testCleanup.ts`) |
| `pins`, `deletionQueue`, `accounts`, `emailChange`, `authConfig`, `harness` | none |

Cause: both files committed real rows (separate connections), then cleaned only `pin_images`, `pins` and (in `imageLimit`) queue rows, and deleted the users. `images.uploader_id` and `pin_registry.owner_id` are `ON DELETE SET NULL`, so the images and registry rows survive with a null owner, are no longer attributable to a test, and `images_forward_only` blocks a plain DELETE. Rows of tests that roll back (most files, all pgTAP files) never reach the DB.

Fix (done): both files now call `cleanupTestRows(userIds)` from `testCleanup.ts` before deleting their users. It deletes only the ids belonging to those users (queue → slots → pins → images → registry), using the single-trigger mechanism of section 3. `session_replication_role = replica` is no longer used anywhere in the tests. Full runs of `npm run test:db` (11 files, 66 tests) and `npx supabase test db` (572 tests) left all totals unchanged.

## 8. Uncertainty

- The 110 registry rows without images are inferred debris (`owner_id is null`, no `pins` row, `deleted_at` set). They are left out on purpose.
- The 225 `pending` images were never finished uploads from tests that made upload slots; no storage object exists for any image.
- The doc's SQL was checked for the trigger mechanism and the counts, but the full scripts have not been run (nothing was executed).
