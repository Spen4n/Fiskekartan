/// <reference types="node" />
// Shared cleanup for the committed (non-rolled-back) integration tests.
//
// `images` and `pin_registry` are append-only by design (images_forward_only blocks DELETE), so a
// plain `delete` leaves the test rows behind. The rows are removed here in one transaction with
// `set local session_replication_role = replica` (triggers off), after everything that references
// them is gone. Only rows that belong to the given test users, or to image ids the test created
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
  return {
    images: [...new Set([...knownImages, ...imgRows.map((r) => r.image_id as string)])],
    pins: pinRows.map((r) => r.pin_id as string),
  }
}

/** Deletes the database rows of the test (queue, alerts, slots, pins, then images and registry with triggers off). */
export async function deleteTestRows({ images, pins }: TestRows): Promise<void> {
  await sql`delete from public.storage_alerts where image_id = any(${images}::uuid[])
            or job_id in (select job_id from public.storage_deletion_queue where image_id = any(${images}::uuid[]))`.catch(warn('alerts'))
  await sql`delete from public.storage_deletion_queue where image_id = any(${images}::uuid[])`.catch(warn('queue'))
  await sql`delete from public.pin_images where image_id = any(${images}::uuid[]) or pin_id = any(${pins}::uuid[])`.catch(warn('slots'))
  await sql`delete from public.pins where pin_id = any(${pins}::uuid[])`.catch(warn('pins'))
  await sql.begin(async (tx) => {
    await tx`set local session_replication_role = replica`
    await tx`delete from public.images where image_id = any(${images}::uuid[])`
    await tx`delete from public.pin_registry where pin_id = any(${pins}::uuid[])`
  }).catch(warn('images and registry'))
}

/** `findTestRows` followed by `deleteTestRows`. */
export async function cleanupTestRows(userIds: string[], knownImages: string[] = []): Promise<void> {
  await deleteTestRows(await findTestRows(userIds, knownImages))
}
