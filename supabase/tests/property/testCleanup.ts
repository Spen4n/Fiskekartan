/// <reference types="node" />
// Shared cleanup for the committed (non-rolled-back) integration tests.
//
// `images` and `pin_registry` are append-only by design (images_forward_only blocks DELETE), so a
// plain `delete` leaves the test rows behind (and deleting the user only sets `uploader_id` and
// `owner_id` to null, so the rows can no longer be attributed). Each test therefore calls this BEFORE
// it deletes its users. The rows are removed in one transaction that disables only the trigger
// `images_forward_only` (foreign keys stay on), after everything that references them is gone. Only rows that belong to the given test users, or to image ids the test created
// itself, are touched. Storage objects and auth users are removed by the caller (Storage API and
// Auth admin API); call `findTestRows` first if the object names are needed.
import { sql } from './harness.ts'

export type TestRows = { images: string[]; pins: string[] }

const warn = (what: string) => (e: unknown) => console.warn(`cleanup: ${what} failed:`, (e as Error).message)

/** Image ids (uploaded by the users, plus `knownImages`) and pin ids (registry rows owned by the users). */
export async function findTestRows(userIds: string[], knownImages: string[] = []): Promise<TestRows> {
  const imgRows = userIds.length
    ? await sql`select image_id from public.images where uploader_id = any(${userIds}::uuid[])`.catch(() => [])
    : []
  const pinRows = userIds.length
    ? await sql`select pin_id from public.pin_registry where owner_id = any(${userIds}::uuid[])`.catch(() => [])
    : []
  // D-43 (task 30.3): retirement clears images.uploader_id, so retired images are found through the
  // pin they were uploaded to as well.
  const pinIds = pinRows.map((r) => r.pin_id as string)
  const pinImgRows = pinIds.length
    ? await sql`select image_id from public.images where uploaded_to_pin_id = any(${pinIds}::uuid[])`.catch(() => [])
    : []
  return {
    images: [...new Set([...knownImages, ...imgRows.map((r) => r.image_id as string), ...pinImgRows.map((r) => r.image_id as string)])],
    pins: pinIds,
  }
}

/** Deletes the database rows of the test (queue, alerts, slots, pins, then images and registry; only `images_forward_only` is disabled). */
export async function deleteTestRows({ images, pins }: TestRows): Promise<void> {
  await sql`delete from public.storage_alerts where image_id = any(${images}::uuid[])
            or job_id in (select job_id from public.storage_deletion_queue where image_id = any(${images}::uuid[]))`.catch(warn('alerts'))
  await sql`delete from public.storage_deletion_queue where image_id = any(${images}::uuid[])`.catch(warn('queue'))
  await sql`delete from public.pin_images where image_id = any(${images}::uuid[]) or pin_id = any(${pins}::uuid[])`.catch(warn('slots'))
  await sql`delete from public.pins where pin_id = any(${pins}::uuid[])`.catch(warn('pins'))
  // Only the one trigger that blocks DELETE is disabled, inside this transaction. Foreign keys stay
  // enforced, so the order (images before registry) is checked by the database. ALTER TABLE takes an
  // ACCESS EXCLUSIVE lock held to commit: other sessions never see the trigger disabled, and a failure
  // rolls the disable back together with the deletes.
  await sql.begin(async (tx) => {
    await tx`set local lock_timeout = '15s'`
    await tx`alter table public.images disable trigger images_forward_only`
    await tx`delete from public.images where image_id = any(${images}::uuid[])`
    await tx`alter table public.images enable trigger images_forward_only`
    await tx`delete from public.pin_registry where pin_id = any(${pins}::uuid[])`
  }).catch(warn('images and registry'))
}

/** `findTestRows` followed by `deleteTestRows`. */
export async function cleanupTestRows(userIds: string[], knownImages: string[] = []): Promise<void> {
  await deleteTestRows(await findTestRows(userIds, knownImages))
}
