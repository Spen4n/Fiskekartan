import fc from 'fast-check'
import { afterAll, describe, expect, it } from 'vitest'
import { asUser, clearAuth, createUser, sql, withRollback, type Tx } from './harness.ts'

afterAll(async () => {
  await sql.end()
})

// ---------------------------------------------------------------------------
// Synthetic data helpers. Time is simulated by offsets from now(), which is fixed
// inside one transaction, so no test sleeps and no test depends on the wall clock.
// ---------------------------------------------------------------------------

type Status = 'pending' | 'active' | 'unreferenced' | 'failed' | 'blocked' | 'deleted'
const STATUSES: Status[] = ['pending', 'active', 'unreferenced', 'failed', 'blocked', 'deleted']
const RETIRED: Status[] = ['unreferenced', 'failed', 'blocked', 'deleted']

interface ImgSpec {
  id: string
  status: Status
  slot: boolean
  rawPath: 'none' | 'own' | 'other'
  hasPath: boolean
  token: string | null
  lease: number | null // seconds relative to now(); null = no lease
  windowOffset: number // upload_window_ends_at relative to now()
  oldCreated: boolean
}

interface Img extends ImgSpec {
  storagePath: string | null
  raw: string | null
  tokenForPath: string
}

interface Ctx {
  owner: string
  pin: string
  sort: number
}

const uuid = fc.uuid()
const leaseArb = fc.constantFrom<number | null>(null, -600, 600)
const imgSpecArb = fc.record({
  id: uuid,
  status: fc.constantFrom(...STATUSES),
  slot: fc.boolean(),
  rawPath: fc.constantFrom<'none' | 'own' | 'other'>('none', 'own', 'other'),
  hasPath: fc.boolean(),
  token: fc.option(uuid, { nil: null }),
  lease: leaseArb,
  windowOffset: fc.constant(-3600),
  oldCreated: fc.boolean(),
})

async function setupPin(tx: Tx): Promise<Ctx> {
  await tx`delete from public.storage_alerts`
  await tx`delete from public.storage_deletion_queue`
  const owner = await createUser(tx, 'dq@example.test')
  await asUser(tx, owner)
  const [{ id }] = await tx`select public.create_pin('Queue', 57.5, 15.5, 'yes', null, null, 'public') as id`
  await clearAuth(tx)
  return { owner, pin: id as string, sort: 0 }
}

async function mkImage(tx: Tx, ctx: Ctx, spec: ImgSpec): Promise<Img> {
  const needsTransition = spec.slot && spec.status !== 'pending' && spec.status !== 'active'
  const insertStatus: Status = !spec.slot
    ? spec.status
    : spec.status === 'pending' || spec.status === 'failed' ? 'pending' : 'active'
  const hasPath = spec.hasPath || insertStatus === 'active' || spec.status === 'active'
  const storagePath = hasPath ? `${spec.id}/${spec.id}.webp` : null
  const raw = spec.rawPath === 'none' ? null : spec.rawPath === 'own' ? `${ctx.owner}/${spec.id}` : `${ctx.owner}/other-${spec.id}`
  const blocked = insertStatus === 'blocked'
  await tx`
    insert into public.images (image_id, uploader_id, uploaded_to_pin_id, raw_path, status, storage_path,
                               upload_window_ends_at, blocked_reason, blocked_at, processing_token,
                               processing_lease_until, created_at)
    values (${spec.id}, ${ctx.owner}, ${ctx.pin}, ${raw}, ${insertStatus}, ${storagePath},
            now() + make_interval(secs => ${spec.windowOffset}::float8),
            ${blocked ? 'admin' : null}, ${blocked ? new Date().toISOString() : null}, ${spec.token},
            ${spec.lease === null ? null : tx`now() + make_interval(secs => ${spec.lease}::float8)`},
            ${spec.oldCreated ? tx`now() - interval '25 hours'` : tx`now()`})`
  if (spec.slot) {
    await tx`insert into public.pin_images (pin_id, image_id, sort_order, slot_state)
             values (${ctx.pin}, ${spec.id}, ${ctx.sort++}, ${insertStatus === 'pending' ? 'reserved' : 'active'})`
    if (needsTransition) {
      if (spec.status === 'failed' || spec.status === 'unreferenced') {
        await tx`update public.images set status = ${spec.status} where image_id = ${spec.id}`
      } else if (spec.status === 'blocked') {
        await tx`update public.images set status = 'blocked', blocked_reason = 'admin', blocked_at = now() where image_id = ${spec.id}`
      } else {
        await tx`update public.images set status = 'unreferenced' where image_id = ${spec.id}`
        await tx`update public.images set status = 'deleted' where image_id = ${spec.id}`
      }
    }
  }
  return { ...spec, storagePath, raw, tokenForPath: spec.id }
}

const asService = (tx: Tx) => tx.unsafe('set local role service_role')
const resetRole = (tx: Tx) => tx.unsafe('reset role')

interface Claimed {
  job_id: string
  lock_token: string
  attempts: number
  precondition_ok: boolean
  refusal_reason: string | null
  raw_object: string | null
  pin_object: string | null
  purge_prefix: string | null
}

async function claimAll(tx: Tx): Promise<Claimed[]> {
  await asService(tx)
  try {
    return (await tx`select * from public.claim_deletion_jobs(100)`) as unknown as Claimed[]
  } finally {
    await resetRole(tx)
  }
}

// ---------------------------------------------------------------------------
// Property 23
// ---------------------------------------------------------------------------

describe('step E deletion queue properties (task 18.10)', () => {
  const offset = fc.oneof(fc.integer({ min: -7200, max: 7200 }), fc.constant(0))

  // Feature: accounts-and-pins, Property 23: Final-pass time
  // Validates: Requirements 20.3
  it('Property 23: final_pass_after is the greatest of now, window end and lease end; a job completes only at or after it', async () => {
    await fc.assert(fc.asyncProperty(
      fc.constantFrom<'raw_cleanup' | 'image_purge'>('raw_cleanup', 'image_purge'),
      offset,
      fc.option(offset, { nil: null }),
      uuid,
      async (jobType, windowOffset, lease, id) => {
        await withRollback(async (tx) => {
          const ctx = await setupPin(tx)
          const img = await mkImage(tx, ctx, {
            id, status: jobType === 'raw_cleanup' ? 'active' : 'unreferenced', slot: false, rawPath: 'own',
            hasPath: true, token: null, lease, windowOffset, oldCreated: false,
          })
          await tx`select private.enqueue_image_job(${img.id}, ${jobType}, 'orphan')`
          const expected = Math.max(0, windowOffset, lease ?? 0)
          const [job] = await tx`
            select job_id, final_pass_after = now() + make_interval(secs => ${expected}::float8) as fp_ok
              from public.storage_deletion_queue where image_id = ${img.id} and job_type = ${jobType}`
          expect(job.fp_ok).toBe(true)

          const [c1] = await claimAll(tx)
          expect(c1.job_id).toBe(job.job_id)
          await asService(tx)
          const [{ r1 }] = await tx`select public.finish_deletion_job(${job.job_id}, ${c1.lock_token}::uuid) as r1`
          await resetRole(tx)

          if (expected > 0) {
            expect(r1).toBe('final_pass_pending')
            const [row] = await tx`
              select done_at, lock_token, attempts, next_attempt_at = final_pass_after as rescheduled
                from public.storage_deletion_queue where job_id = ${job.job_id}`
            expect(row.done_at).toBeNull()
            expect(row.lock_token).toBeNull()
            expect(row.attempts).toBe(0)
            expect(row.rescheduled).toBe(true)
            // a duplicate enqueue while the job is open adds nothing
            await tx`select private.enqueue_image_job(${img.id}, ${jobType}, 'orphan')`
            const [{ n }] = await tx`select count(*)::int as n from public.storage_deletion_queue where image_id = ${img.id} and job_type = ${jobType}`
            expect(n).toBe(1)
            // simulate the passage of time by backdating, then run the final pass
            await tx`update public.storage_deletion_queue set final_pass_after = now(), next_attempt_at = now() where job_id = ${job.job_id}`
            const [c2] = await claimAll(tx)
            await asService(tx)
            const [{ r2 }] = await tx`select public.finish_deletion_job(${job.job_id}, ${c2.lock_token}::uuid) as r2`
            await resetRole(tx)
            expect(r2).toBe('completed')
          } else {
            expect(r1).toBe('completed')
          }

          const [done] = await tx`select done_at is not null as done from public.storage_deletion_queue where job_id = ${job.job_id}`
          expect(done.done).toBe(true)
          // a completed job never blocks a later job of the same type
          await tx`select private.enqueue_image_job(${img.id}, ${jobType}, 'orphan')`
          const [{ open, total }] = await tx`
            select count(*) filter (where done_at is null)::int as open, count(*)::int as total
              from public.storage_deletion_queue where image_id = ${img.id} and job_type = ${jobType}`
          expect(open).toBe(1)
          expect(total).toBe(2)
        })
      },
    ), { numRuns: 40 })
  }, 300_000)

  // -------------------------------------------------------------------------
  // Property 24
  // -------------------------------------------------------------------------

  const pathKind = fc.constantFrom('fresh', 'storage', 'currentToken', 'otherImage', 'upper', 'noWebp', 'traversal', 'noExt')
  const UUID_RE = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'

  // Feature: accounts-and-pins, Property 24: Deletion job preconditions
  // Validates: Requirements 20.4, 20.5, 20.6, 20.7, 20.13
  it('Property 24: claim reports precondition_ok exactly per the table and names only the allowed objects', async () => {
    await fc.assert(fc.asyncProperty(
      fc.constantFrom<'raw_cleanup' | 'image_purge' | 'artifact_cleanup'>('raw_cleanup', 'image_purge', 'artifact_cleanup'),
      imgSpecArb, pathKind, uuid, uuid,
      async (jobType, spec, kind, fresh, otherId) => {
        await withRollback(async (tx) => {
          const ctx = await setupPin(tx)
          const img = await mkImage(tx, ctx, spec)
          let path: string | null = null
          if (jobType === 'artifact_cleanup') {
            path = {
              fresh: `${img.id}/${fresh}.webp`,
              storage: img.storagePath ?? `${img.id}/${fresh}.webp`,
              currentToken: `${img.id}/${img.token ?? fresh}.webp`,
              otherImage: `${otherId}/${fresh}.webp`,
              upper: `${img.id}/${fresh.toUpperCase()}.webp`,
              noWebp: `${img.id}/${fresh}.png`,
              traversal: `${img.id}/../${fresh}.webp`,
              noExt: `${img.id}/${fresh}`,
            }[kind]!
            await tx`insert into public.storage_deletion_queue (image_id, job_type, object_path, reason)
                     values (${img.id}, 'artifact_cleanup', ${path}, 'orphan')`
          } else {
            await tx`select private.enqueue_image_job(${img.id}, ${jobType}, 'orphan')`
          }

          // Independent statement of the precondition table.
          let ok: boolean
          if (jobType === 'raw_cleanup') {
            ok = img.status !== 'pending'
          } else if (jobType === 'image_purge') {
            ok = RETIRED.includes(img.status) && !img.slot
          } else {
            const m = new RegExp(`^(${UUID_RE})/(${UUID_RE})\\.webp$`).exec(path!)
            ok = m !== null && m[1] === img.id && path !== img.storagePath
              && !(img.token !== null && m[2] === img.token && img.lease !== null && img.lease > 0)
          }

          const objectsBefore = await tx`select bucket_id, name from storage.objects order by bucket_id, name`
          const claimed = await claimAll(tx)
          expect(claimed).toHaveLength(1)
          const c = claimed[0]
          expect(c.attempts).toBe(1)
          expect(c.precondition_ok).toBe(ok)
          if (ok) {
            expect(c.refusal_reason).toBeNull()
            if (jobType === 'raw_cleanup') {
              expect([c.raw_object, c.pin_object, c.purge_prefix]).toEqual([img.raw, null, null])
            } else if (jobType === 'image_purge') {
              expect([c.raw_object, c.pin_object, c.purge_prefix]).toEqual([img.raw, null, `${img.id}/`])
            } else {
              expect([c.raw_object, c.pin_object, c.purge_prefix]).toEqual([null, path, null])
              expect(c.pin_object).not.toBe(img.storagePath)
            }
          } else {
            expect(c.refusal_reason).toBeTruthy()
            expect([c.raw_object, c.pin_object, c.purge_prefix]).toEqual([null, null, null])
            await asService(tx)
            const [{ r }] = await tx`select public.refuse_deletion_job(${c.job_id}, ${c.lock_token}::uuid, ${c.refusal_reason}) as r`
            await resetRole(tx)
            expect(r).toBe('refused')
            const [job] = await tx`select done_at is not null as closed, lock_token from public.storage_deletion_queue where job_id = ${c.job_id}`
            expect(job.closed).toBe(true)
            expect(job.lock_token).toBeNull()
            const alerts = await tx`select alert_type, image_id from public.storage_alerts where job_id = ${c.job_id}`
            expect(alerts).toHaveLength(1)
            expect(alerts[0].alert_type).toBe('job_precondition_refused')
            expect(alerts[0].image_id).toBe(img.id)
            const [after] = await tx`select status, raw_path, storage_path from public.images where image_id = ${img.id}`
            expect([after.status, after.raw_path, after.storage_path]).toEqual([img.status, img.raw, img.storagePath])
          }
          const objectsAfter = await tx`select bucket_id, name from storage.objects order by bucket_id, name`
          expect(objectsAfter).toEqual(objectsBefore)
        })
      },
    ), { numRuns: 80 })
  }, 300_000)
})

// ---------------------------------------------------------------------------
// Property 25
// ---------------------------------------------------------------------------

interface ObjSpec {
  kind: 'own' | 'artifact' | 'raw' | 'unknownPin' | 'unknownRaw' | 'malformed'
  img: number
  current: boolean
  tok: string
  id: string
  variant: number
  age: number
}

const objSpecArb: fc.Arbitrary<ObjSpec> = fc.record({
  kind: fc.constantFrom('own', 'artifact', 'artifact', 'raw', 'raw', 'unknownPin', 'unknownRaw', 'malformed'),
  img: fc.nat({ max: 5 }),
  current: fc.boolean(),
  tok: uuid,
  id: uuid,
  variant: fc.nat({ max: 4 }),
  age: fc.constantFrom(1, 23, 25, 200),
})

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const PIN_RE = new RegExp(`^(${UUID})/(${UUID})\\.webp$`)
const RAW_RE = new RegExp(`^(${UUID})/(${UUID})$`)

describe('step E reconciler property (task 18.10)', () => {
  // Feature: accounts-and-pins, Property 25: Reconciler classification
  // Validates: Requirements 20.10, 20.11, 20.13
  it('Property 25: reconcile_storage schedules exactly the classified job, alerts on unknown objects, deletes nothing, and is idempotent', async () => {
    await fc.assert(fc.asyncProperty(
      fc.array(imgSpecArb, { minLength: 1, maxLength: 6 }),
      fc.array(objSpecArb, { minLength: 0, maxLength: 10 }),
      async (specs, objSpecs) => {
        await withRollback(async (tx) => {
          await tx`set local storage.allow_delete_query = 'true'`
          await tx`delete from storage.objects where bucket_id in ('pin-images', 'uploads-raw')`
          const ctx = await setupPin(tx)
          const imgs: Img[] = []
          const seen = new Set<string>()
          for (const s of specs) {
            if (seen.has(s.id)) continue
            seen.add(s.id)
            imgs.push(await mkImage(tx, ctx, s))
          }
          const byId = new Map(imgs.map((i) => [i.id, i]))

          // Build the object list (deduplicated by bucket and name).
          const objects = new Map<string, { bucket: string; name: string; age: number }>()
          const add = (bucket: string, name: string, age: number) => {
            if (!objects.has(`${bucket}|${name}`)) objects.set(`${bucket}|${name}`, { bucket, name, age })
          }
          for (const o of objSpecs) {
            const img = imgs[o.img % imgs.length]
            if (o.kind === 'own') {
              if (img.storagePath) add('pin-images', img.storagePath, o.age)
            } else if (o.kind === 'artifact') {
              add('pin-images', `${img.id}/${o.current && img.token ? img.token : o.tok}.webp`, o.age)
            } else if (o.kind === 'raw') {
              add('uploads-raw', `${ctx.owner}/${img.id}`, o.age)
            } else if (o.kind === 'unknownPin') {
              add('pin-images', `${o.id}/${o.tok}.webp`, o.age)
            } else if (o.kind === 'unknownRaw') {
              add('uploads-raw', `${ctx.owner}/${o.id}`, o.age)
            } else {
              const v = [
                ['pin-images', 'not-an-image-folder/file.webp'],
                ['pin-images', `${img.id}/not-a-token.webp`],
                ['pin-images', `${img.id}/${o.tok}.png`],
                ['uploads-raw', `${img.id}`],
                ['uploads-raw', `${ctx.owner}/${img.id}.webp`],
              ][o.variant]
              add(v[0], v[1], o.age)
            }
          }
          for (const o of objects.values()) {
            await tx`insert into storage.objects (bucket_id, name, created_at, updated_at)
                     values (${o.bucket}, ${o.name}, now() - make_interval(hours => ${o.age}), now() - make_interval(hours => ${o.age}))`
          }

          // Independent statement of the classification table.
          const jobs = new Set<string>()
          const unknown = new Set<string>()
          const restored = new Set<string>()
          for (const o of objects.values()) {
            if (o.age <= 24) continue
            const m = (o.bucket === 'pin-images' ? PIN_RE : RAW_RE).exec(o.name)
            const img = m ? byId.get(o.bucket === 'pin-images' ? m[1] : m[2]) : undefined
            let job: string | null
            if (!m || !img) {
              job = 'unknown'
            } else if (RETIRED.includes(img.status)) {
              job = img.slot ? null : `${img.id}|image_purge|`
            } else if (o.bucket === 'pin-images') {
              const held = img.token === m[2] && img.lease !== null && img.lease > 0
              job = o.name === img.storagePath || held ? null : `${img.id}|artifact_cleanup|${o.name}`
            } else {
              job = img.status === 'active' ? `${img.id}|raw_cleanup|` : null
            }
            if (img && job && job !== 'unknown' && o.bucket === 'uploads-raw' && img.raw !== o.name) {
              if (img.raw === null) restored.add(img.id)
              else job = 'unknown'
            }
            if (job === 'unknown') unknown.add(`unknown image object bucket=${o.bucket} name=${o.name}`)
            else if (job) jobs.add(job)
          }
          const missing = imgs
            .filter((i) => i.status === 'active' && i.oldCreated
              && !objects.has(`pin-images|${i.storagePath}`))
            .map((i) => i.id).sort()

          const countBefore = (await tx`select count(*)::int as n from storage.objects`)[0].n
          const snapshot = async () => ({
            jobs: (await tx`select image_id, job_type, coalesce(object_path, '') as p from public.storage_deletion_queue
                             where done_at is null`).map((r) => `${r.image_id}|${r.job_type}|${r.p}`).sort(),
            alerts: (await tx`select detail, image_id from public.storage_alerts
                               where alert_type = 'unknown_image_object' and resolved_at is null`)
              .map((r) => `${r.image_id ?? ''}|${r.detail}`).sort(),
            n: (await tx`select count(*)::int as n from storage.objects`)[0].n as number,
          })

          await tx`select private.reconcile_storage()`
          const first = await snapshot()
          expect(first.jobs).toEqual([...jobs].sort())
          expect(first.n).toBe(countBefore)
          const sanitized = (await tx`select private.sanitize_alert_detail(d) as d from unnest(${[...unknown]}::text[]) d`).map((r) => r.d as string)
          const unknownAlerts = first.alerts.filter((a) => a.startsWith('|')).map((a) => a.slice(1)).sort()
          expect(unknownAlerts).toEqual([...sanitized].sort())
          // Only this test's own images: committed leftover images from other runs also raise
          // missing-file alerts, and they are not part of this fixture.
          const missingAlerts = first.alerts.filter((a) => !a.startsWith('|') && byId.has(a.split('|')[0]))
          expect(missingAlerts.map((a) => a.split('|')[0]).sort()).toEqual(missing)
          expect(missingAlerts.every((a) => a.split('|')[1].startsWith('missing_file:'))).toBe(true)
          for (const i of imgs) {
            const [{ raw_path }] = await tx`select raw_path from public.images where image_id = ${i.id}`
            expect(raw_path).toBe(restored.has(i.id) ? `${ctx.owner}/${i.id}` : i.raw)
          }
          // no job is ever scheduled for an object younger than 24 hours alone
          // (covered by the exact job set above); a second run changes nothing
          await tx`select private.reconcile_storage()`
          expect(await snapshot()).toEqual(first)
        })
      },
    ), { numRuns: 40 })
  }, 300_000)
})
