/// <reference types="node" />
// Removal and race tests for step E (accounts-and-pins task 18.11).
//
//   Property 21  total removal leaves no references (fast-check, rolled back)
//   Property 43  processing lease and idempotent retry (fast-check, rolled back, time simulated
//                by backdating processing_lease_until)
//   Scripts      real, separate, committed connections and the real Edge Functions:
//                (a) activate vs delete_image_everywhere   (b) activate vs delete_own_pin
//                (c) two process-upload calls              (d) interrupted run, unknown outcome
//                (e) two storage workers                   (f) favourite vs delete_image_everywhere
//
// The scripts need the local stack with Edge Functions running and, for (c) and (d), internet
// access to jsDelivr (the process-upload codecs are fetched at cold start). The stack URL and keys
// are read at runtime from `supabase status -o env` and never written to disk. Everything the
// scripts commit (users, pins, images, queue rows, Storage objects) is removed in afterAll.
// The one-minute pg_cron tick of the storage worker is switched off for the whole file and
// switched back on in afterAll, because it would claim the jobs the scripts are about to claim.
//
// TODO (tasks 20.8 and 20.10, step F): `admin_remove_image` and `prepare_account_deletion` do not
// exist yet. Property 21 covers the administrator, privacy-request and account-deletion reasons
// through the shared mechanism they will call, private.retire_image(id, 'total', reason). When the
// two functions exist, add them to the removal operations of Property 21 and to script (f).
import { execSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { deflateSync } from 'node:zlib'
import fc from 'fast-check'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { LOCAL_DB_URL, asUser, clearAuth, createUser, expectError, sql, withRollback } from './harness.ts'
import { deleteTestRows, findTestRows } from './testCleanup.ts'

// ---- stack access and Storage helpers --------------------------------------------------------
type Stack = { API: string; ANON: string; SERVICE: string; SECRET: string }
let stackEnv: Stack | null = null
function stack(): Stack {
  if (stackEnv) return stackEnv
  const env = Object.fromEntries(
    execSync('npx supabase status -o env', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split(/\r?\n/)
      .map((l) => /^([A-Z0-9_]+)="?(.*?)"?$/.exec(l)).filter((m): m is RegExpExecArray => !!m).map((m) => [m[1], m[2]]))
  const s = { API: env.API_URL, ANON: env.ANON_KEY, SERVICE: env.SERVICE_ROLE_KEY, SECRET: env.SECRET_KEY }
  if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(s.API) || !s.ANON || !s.SERVICE || !s.SECRET) throw new Error('local Supabase stack not running')
  return (stackEnv = s)
}

type Res = { status: number; body: Buffer }
async function call(path: string, opts: { method?: string; token?: string; json?: unknown; raw?: Uint8Array; form?: FormData; headers?: Record<string, string> } = {}): Promise<Res> {
  const { API, ANON } = stack()
  const headers: Record<string, string> = { apikey: ANON, Authorization: `Bearer ${opts.token ?? ANON}`, ...opts.headers }
  let body: RequestInit['body']
  if (opts.json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(opts.json) }
  else if (opts.form) body = opts.form
  else if (opts.raw) body = opts.raw as unknown as RequestInit['body']
  const res = await fetch(`${API}${path}`, { method: opts.method ?? 'GET', headers, body })
  return { status: res.status, body: Buffer.from(await res.arrayBuffer()) }
}
const jsonOf = (r: Res) => JSON.parse(r.body.toString('utf8') || 'null')

const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
function crc32(b: Buffer): number { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}
/** A valid 16x16 RGB PNG, generated in memory. */
function makePng(): Buffer {
  const w = 16, h = 16
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2
  const raw = Buffer.alloc((w * 3 + 1) * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w * 3; x++) raw[y * (w * 3 + 1) + 1 + x] = (x * 7 + y * 13) & 0xff
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
/** Bytes for objects placed directly in pin-images; Storage checks only the MIME type. */
const FAKE_WEBP = Buffer.from('RIFF\x0c\x00\x00\x00WEBPVP8 ', 'latin1')

async function putObject(bucket: string, path: string, bytes: Uint8Array, type: string) {
  const r = await call(`/storage/v1/object/${bucket}/${path}`, { method: 'POST', token: stack().SERVICE, raw: bytes, headers: { 'Content-Type': type, 'x-upsert': 'true' } })
  expect(r.status, `put ${bucket}/${path}: ${r.body.toString('utf8')}`).toBe(200)
}
async function removeObjects(bucket: string, paths: string[]) {
  for (let i = 0; i < paths.length; i += 50) {
    await call(`/storage/v1/object/${bucket}`, { method: 'DELETE', token: stack().SERVICE, json: { prefixes: paths.slice(i, i + 50) } })
  }
}
/** Object names of an image in both buckets, read from the Storage table. */
async function objectsOf(imageIds: string[]): Promise<{ bucket: string; name: string }[]> {
  const rows = await sql`select bucket_id, name from storage.objects
    where (bucket_id = 'pin-images' and split_part(name, '/', 1) = any(${imageIds}::text[]))
       or (bucket_id = 'uploads-raw' and split_part(name, '/', 2) = any(${imageIds}::text[]))`
  return rows.map((r) => ({ bucket: r.bucket_id as string, name: r.name as string }))
}

// ---- committed fixtures and cleanup -------------------------------------------------------------
const committedUsers = new Set<string>()
const trackedImages = new Set<string>()
let cronJob: { id: number; wasActive: boolean } | null = null

async function cleanupCommitted() {
  const users = [...committedUsers]
  const warn = (what: string) => (e: unknown) => console.warn(`cleanup: ${what} failed:`, (e as Error).message)
  const rows = await findTestRows(users, [...trackedImages])
  const { images } = rows
  if (images.length) {
    const objs = await objectsOf(images).catch(() => [])
    for (const bucket of ['pin-images', 'uploads-raw']) {
      await removeObjects(bucket, objs.filter((o) => o.bucket === bucket).map((o) => o.name)).catch(warn('storage'))
    }
  }
  // images and pin_registry rows are append-only by design; deleteTestRows removes them with triggers off.
  await deleteTestRows(rows)
  if (users.length) await sql`delete from auth.users where id = any(${users}::uuid[])`.catch(warn('users'))
}

beforeAll(async () => {
  const [job] = await sql`select jobid, active from cron.job where jobname = 'storage-worker-tick'`
  if (job) {
    cronJob = { id: Number(job.jobid), wasActive: job.active as boolean }
    await sql`select cron.alter_job(${cronJob.id}::bigint, active := false)`
  }
})

afterAll(async () => {
  try {
    await cleanupCommitted()
  } finally {
    try {
      if (cronJob?.wasActive) await sql`select cron.alter_job(${cronJob.id}::bigint, active := true)`
    } finally {
      await sql.end()
    }
  }
})

async function sqlUser(label: string): Promise<string> {
  const [{ id }] = await sql`select tests.create_user(${`races-${label}-${randomUUID()}@example.test`}) as id`
  committedUsers.add(id as string)
  return id as string
}
async function committedPin(owner: string, visibility = 'public'): Promise<string> {
  return sql.begin(async (tx) => {
    await tx`select tests.authenticate_as(${owner}::uuid)`
    return (await tx`select public.create_pin('Race', 57, 15, 'yes', null, null, ${visibility}) as id`)[0].id as string
  })
}
async function reserve(owner: string, pin: string): Promise<{ imageId: string; rawPath: string }> {
  const r = await sql.begin(async (tx) => {
    await tx`select tests.authenticate_as(${owner}::uuid)`
    return (await tx`select * from public.request_upload(${pin}, 'image/png', 100)`)[0]
  })
  trackedImages.add(r.image_id as string)
  return { imageId: r.image_id as string, rawPath: r.raw_path as string }
}
async function claim(imageId: string): Promise<{ token: string; path: string }> {
  const [{ c }] = await sql`select public.claim_image_processing(${imageId}) as c`
  expect(c.result).toBe('claimed')
  return { token: c.token as string, path: `${imageId}/${c.token}.webp` }
}

/**
 * Opens one connection per worker, each starts a transaction and waits on an advisory lock held
 * by a coordinator transaction. When all wait, the coordinator commits and every worker starts
 * at the same moment (same technique as imageLimit.test.ts).
 */
type Tx2 = postgres.TransactionSql
type Work<T> = { prepare?: (tx: Tx2) => Promise<unknown>; run: (tx: Tx2) => Promise<T> }
/** Each worker may prepare (for example set its role) before the barrier; after it a random 0-20 ms delay varies who goes first. */
async function race<T>(works: Array<Work<T>>) {
  const n = works.length
  const key = Math.floor(Math.random() * 2_000_000_000) + 1
  const clients = works.map(() => postgres(LOCAL_DB_URL, { max: 1, onnotice: () => {} }))
  let workers: Promise<PromiseSettledResult<T>[]> = Promise.resolve([])
  try {
    await sql.begin(async (coordinator) => {
      await coordinator`select pg_advisory_xact_lock(${key})`
      workers = Promise.allSettled(clients.map((c, i) => c.begin(async (tx) => {
        await works[i].prepare?.(tx)
        await tx`select pg_advisory_xact_lock_shared(${key})`
        await new Promise((r) => setTimeout(r, Math.random() * 20))
        return works[i].run(tx)
      })))
      const deadline = Date.now() + 15_000
      for (;;) {
        const [{ waiting }] = await coordinator`select count(*)::int as waiting from pg_locks where locktype = 'advisory' and not granted and objid = ${key}`
        if (waiting >= n) break
        if (Date.now() > deadline) throw new Error('workers did not reach the barrier')
        await new Promise((r) => setTimeout(r, 20))
      }
    })
    return await workers
  } finally {
    await Promise.allSettled(clients.map((c) => c.end()))
  }
}
function fulfilled<T>(results: PromiseSettledResult<T>[]): T[] {
  return results.map((r) => {
    if (r.status === 'rejected') throw r.reason
    return r.value
  })
}

const asOwner = (uid: string) => (tx: postgres.TransactionSql) => tx`select tests.authenticate_as(${uid}::uuid)`

/** Backdates the open jobs of the images so that the next claim sees them and the final pass is over. */
async function makeDue(imageIds: string[]) {
  await sql`update public.storage_deletion_queue
              set next_attempt_at = now() - interval '1 day', final_pass_after = now() - interval '1 minute', locked_until = null
            where image_id = any(${imageIds}::uuid[]) and done_at is null`
}
/** claim_deletion_jobs as the worker calls it. Jobs of other images are put back untouched. */
async function claimJobsOf(imageIds: string[]) {
  const jobs = await sql`select * from public.claim_deletion_jobs(100)`
  for (const j of jobs.filter((x) => !imageIds.includes(x.image_id))) {
    await sql`update public.storage_deletion_queue set locked_until = null, lock_token = null, attempts = attempts - 1 where job_id = ${j.job_id}`
  }
  return jobs.filter((x) => imageIds.includes(x.image_id))
}
/**
 * The final pass of the worker, step by step: make the jobs due, claim them, check that each
 * precondition holds, delete what the job names through the Storage API, finish the job.
 * Afterwards no object of the images may be left in either bucket.
 */
async function finalPass(imageIds: string[]) {
  await makeDue(imageIds)
  for (let round = 0; round < 3; round++) {
    const jobs = await claimJobsOf(imageIds)
    if (jobs.length === 0) break
    for (const j of jobs) {
      expect(j.precondition_ok, `job ${j.job_type}: ${j.refusal_reason}`).toBe(true)
      if (j.purge_prefix) {
        expect(j.purge_prefix).toBe(`${j.image_id}/`) // covers every {image_id}/{token}.webp
        const names = (await sql`select name from storage.objects where bucket_id = 'pin-images' and name like ${j.purge_prefix + '%'}`).map((r) => r.name as string)
        await removeObjects('pin-images', names)
      }
      if (j.pin_object) await removeObjects('pin-images', [j.pin_object as string])
      if (j.raw_object) await removeObjects('uploads-raw', [j.raw_object as string])
      const [{ r }] = await sql`select public.finish_deletion_job(${j.job_id}, ${j.lock_token}::uuid) as r`
      expect(r).toBe('completed')
    }
  }
  expect(await objectsOf(imageIds), 'orphan files after the final pass').toEqual([])
  const open = await sql`select job_id from public.storage_deletion_queue where image_id = any(${imageIds}::uuid[]) and done_at is null`
  expect(open).toHaveLength(0)
}

// ===========================================================================================
// Property 21 (single transaction, random operation sequences)
// ===========================================================================================

type Reason = 'uploader' | 'admin' | 'privacy_request' | 'account_deleted'
type Op21 =
  | { k: 'fav'; fan: number; own: boolean }
  | { k: 'delEverywhere'; img: number }
  | { k: 'delPin'; pin: number }
  | { k: 'retire'; img: number; reason: Exclude<Reason, 'uploader'> }

const op21: fc.Arbitrary<Op21> = fc.oneof(
  { weight: 3, arbitrary: fc.record({ k: fc.constant('fav' as const), fan: fc.integer({ min: 0, max: 1 }), own: fc.boolean() }) },
  { weight: 3, arbitrary: fc.record({ k: fc.constant('delEverywhere' as const), img: fc.integer({ min: 0, max: 30 }) }) },
  { weight: 1, arbitrary: fc.record({ k: fc.constant('delPin' as const), pin: fc.integer({ min: 0, max: 5 }) }) },
  { weight: 2, arbitrary: fc.record({ k: fc.constant('retire' as const), img: fc.integer({ min: 0, max: 30 }), reason: fc.constantFrom('admin' as const, 'privacy_request' as const, 'account_deleted' as const) }) },
)

describe('Property 21: total removal leaves no references (task 18.11)', () => {
  // Feature: accounts-and-pins, Property 21: Total removal leaves no references
  // Validates: Requirements 16.3, 16.4, 16.5, 19.6, 19.8, 19.11
  it('after uploader, administrator, privacy and account-deletion removal no slot references the image on any pin', async () => {
    await fc.assert(fc.asyncProperty(
      fc.array(fc.constantFrom('active' as const, 'pending' as const), { minLength: 1, maxLength: 3 }),
      fc.array(op21, { minLength: 1, maxLength: 14 }),
      async (initial, ops) => {
        await withRollback(async (tx) => {
          const owner = await createUser(tx, 'p21o@example.test')
          const fans = [await createUser(tx, 'p21a@example.test'), await createUser(tx, 'p21b@example.test')]
          const late = await createUser(tx, 'p21l@example.test')
          await asUser(tx, owner)
          const [{ id: original }] = await tx`select public.create_pin('Removal', 57.5, 15.5, 'yes', null, null, 'public') as id`
          await clearAuth(tx)

          // `pin` is the pin the image was uploaded to (images.uploaded_to_pin_id).
          const images: { id: string; uploader: string; pin: string }[] = []
          for (const kind of initial) {
            const [{ id }] = kind === 'active'
              ? await tx`select tests.add_active_image(${original}, ${owner}) as id`
              : await tx`select tests.add_pending_image(${original}, ${owner}) as id`
            images.push({ id, uploader: owner, pin: original })
          }
          const pins: { id: string; owner: string; live: boolean }[] = [{ id: original, owner, live: true }]
          const copyOf = new Map<number, string>()
          const removed = new Map<string, Reason>()

          const check = async () => {
            for (const [id, reason] of removed) {
              const [img] = await tx`select status, blocked_reason from public.images where image_id = ${id}`
              expect(img.status, 'removed image status').toBe('blocked')
              expect(img.blocked_reason).toBe(reason)
              const [{ n }] = await tx`select count(*)::int as n from public.pin_images where image_id = ${id}`
              expect(n, 'slots left for a removed image').toBe(0)
              const [{ jobs }] = await tx`select count(*)::int as jobs from public.storage_deletion_queue where image_id = ${id} and job_type = 'image_purge'`
              expect(jobs, 'image_purge job').toBeGreaterThan(0)
            }
            for (const img of images.filter((i) => !removed.has(i.id))) {
              const [row] = await tx`select status from public.images where image_id = ${img.id}`
              expect(row.status, 'untouched image').not.toBe('blocked')
            }
          }

          for (const op of ops) {
            if (op.k === 'fav') {
              if (pins[0].live && !copyOf.has(op.fan)) {
                await asUser(tx, fans[op.fan])
                const [{ id }] = await tx`select public.favorite_pin(${original}) as id`
                await clearAuth(tx)
                copyOf.set(op.fan, id)
                pins.push({ id, owner: fans[op.fan], live: true })
                if (op.own) {
                  const [{ id: imgId }] = await tx`select tests.add_active_image(${id}, ${fans[op.fan]}) as id`
                  images.push({ id: imgId, uploader: fans[op.fan], pin: id })
                }
              }
            } else if (op.k === 'delEverywhere') {
              const img = images[op.img % images.length]
              await asUser(tx, img.uploader)
              if (removed.has(img.id)) {
                // D-43 (task 30.3): retirement cleared uploader_id, so a repeated call is not_owner.
                await tx`savepoint s`
                expect((await expectError(() => tx`select public.delete_image_everywhere(${img.id})`)).code).toBe('FK002')
                await tx`rollback to savepoint s`
              } else {
                await tx`select public.delete_image_everywhere(${img.id})`
                removed.set(img.id, 'uploader')
              }
              await clearAuth(tx)
            } else if (op.k === 'delPin') {
              const live = pins.filter((p) => p.live)
              if (live.length > 0) {
                const target = live[op.pin % live.length]
                // D-41 (task 30.1): deleting a pin removes every image uploaded to it everywhere.
                const own = images.filter((i) => i.pin === target.id)
                await asUser(tx, target.owner)
                await tx`select public.delete_own_pin(${target.id})`
                await clearAuth(tx)
                target.live = false
                for (const r of own) if (!removed.has(r.id)) removed.set(r.id, 'uploader')
              }
            } else {
              const img = images[op.img % images.length]
              await tx`select private.retire_image(${img.id}, 'total', ${op.reason})`
              if (!removed.has(img.id)) removed.set(img.id, op.reason)
            }
            await check()
          }

          // A favourite taken afterwards must not bring a removed image back.
          if (pins[0].live) {
            await asUser(tx, late)
            const [{ id: copy }] = await tx`select public.favorite_pin(${original}) as id`
            await clearAuth(tx)
            const slots = await tx`select image_id from public.pin_images where pin_id = ${copy}`
            for (const s of slots) expect(removed.has(s.image_id), 'favourite copied a removed image').toBe(false)
          }
          // Referencing a removed image again is refused (image_unavailable, FK004).
          const livePin = pins.find((p) => p.live)
          if (livePin) {
            for (const id of [...removed.keys()].slice(0, 2)) {
              const [{ free }] = await tx`select min(g)::int as free from generate_series(0, 6) g
                                          where not exists (select 1 from public.pin_images s where s.pin_id = ${livePin.id} and s.sort_order = g)`
              if (free === null) continue
              await tx`savepoint s`
              const err = await expectError(() => tx`insert into public.pin_images (pin_id, image_id, sort_order, slot_state) values (${livePin.id}, ${id}, ${free}, 'active')`)
              expect(err.code).toBe('FK004')
              await tx`rollback to savepoint s`
            }
          }
          await check()
        })
      }), { numRuns: 40 })
  }, 300_000)
})

// ===========================================================================================
// Property 43 (single transaction; time simulated by backdating processing_lease_until)
// ===========================================================================================

type Op43 =
  | { k: 'claim'; p: number }
  | { k: 'activate'; p: number; arbToken: boolean; badPath: boolean; rnd: string }
  | { k: 'fail'; p: number; arbToken: boolean; rnd: string }
  | { k: 'release'; p: number; arbToken: boolean; rnd: string }
  | { k: 'expire' }

const proc = fc.integer({ min: 0, max: 2 })
const op43: fc.Arbitrary<Op43> = fc.oneof(
  { weight: 4, arbitrary: fc.record({ k: fc.constant('claim' as const), p: proc }) },
  { weight: 4, arbitrary: fc.record({ k: fc.constant('activate' as const), p: proc, arbToken: fc.boolean(), badPath: fc.boolean(), rnd: fc.uuid() }) },
  { weight: 1, arbitrary: fc.record({ k: fc.constant('fail' as const), p: proc, arbToken: fc.boolean(), rnd: fc.uuid() }) },
  { weight: 2, arbitrary: fc.record({ k: fc.constant('release' as const), p: proc, arbToken: fc.boolean(), rnd: fc.uuid() }) },
  { weight: 3, arbitrary: fc.record({ k: fc.constant('expire' as const) }) },
)

describe('Property 43: processing lease and idempotent retry (task 18.11)', () => {
  // Feature: accounts-and-pins, Property 43: Processing lease and idempotent retry
  // Validates: Requirements 17.23, 17.24, 17.25, 17.26, 17.27, 17.28, 29.4, 29.5
  it('random claim, activate, fail, release and expiry steps by 3 processors keep one valid lease and end in a consistent state', async () => {
    await fc.assert(fc.asyncProperty(fc.array(op43, { minLength: 1, maxLength: 25 }), async (ops) => {
      await withRollback(async (tx) => {
        const owner = await createUser(tx, 'p43@example.test')
        await asUser(tx, owner)
        const [{ id: pin }] = await tx`select public.create_pin('Lease', 57.5, 15.5, 'yes', null, null, 'private') as id`
        const [{ image_id: id }] = await tx`select * from public.request_upload(${pin}, 'image/jpeg', 100)`
        await clearAuth(tx)

        const m = { status: 'pending' as 'pending' | 'active' | 'failed', token: null as string | null, leaseValid: false, storagePath: null as string | null, activations: 0 }
        const issued = new Set<string>()
        const held: (string | null)[] = [null, null, null]

        const state = async () => (await tx`select status, storage_path, processing_token,
            processing_lease_until > now() as valid, processing_lease_until <= now() + interval '3 minutes' as within,
            processing_lease_until is not null as has_lease
          from public.images where image_id = ${id}`)[0]
        const slotCounts = async () => (await tx`select slot_state, count(*)::int as n from public.pin_images where image_id = ${id} group by 1`)
        const tokenOf = (op: { p: number; arbToken: boolean; rnd: string }) => op.arbToken ? op.rnd : (held[op.p] ?? op.rnd)

        for (const op of ops) {
          if (op.k === 'claim') {
            const before = (await tx`select to_jsonb(i) as j from public.images i where image_id = ${id}`)[0].j
            const [{ c }] = await tx`select public.claim_image_processing(${id}) as c`
            if (m.status === 'active') {
              expect(c.result).toBe('already_active')
              expect((await tx`select to_jsonb(i) as j from public.images i where image_id = ${id}`)[0].j, 'claim on an active image changes nothing').toEqual(before)
            } else if (m.status === 'failed') {
              expect(c.result).toBe('failed')
            } else if (m.leaseValid) {
              expect(c.result).toBe('processing_in_progress')
              expect((await state()).processing_token, 'token kept while the lease is valid').toBe(m.token)
            } else {
              expect(c.result).toBe('claimed')
              expect(issued.has(c.token), 'a token is never issued twice').toBe(false)
              issued.add(c.token)
              m.token = c.token
              m.leaseValid = true
              held[op.p] = c.token
            }
          } else if (op.k === 'activate') {
            const token = tokenOf(op)
            const path = `${id}/${op.badPath ? op.rnd : token}.webp`
            const [{ a }] = await tx`select public.activate_image(${id}, ${token}::uuid, ${path}) as a`
            if (m.status === 'active') {
              expect(a.result).toBe(path === m.storagePath ? 'already_active' : 'refused')
            } else if (m.status === 'pending' && token === m.token && m.leaseValid && path === `${id}/${token}.webp`) {
              expect(a.result).toBe('activated')
              m.status = 'active'
              m.storagePath = path
              m.activations++
            } else {
              expect(a.result).toBe('refused')
            }
          } else if (op.k === 'fail') {
            const token = tokenOf(op)
            const [{ f }] = await tx`select public.fail_image(${id}, ${token}::uuid) as f`
            if (m.status === 'failed') {
              expect(f.result).toBe('already_failed')
            } else if (m.status === 'pending' && token === m.token) {
              expect(f.result).toBe('failed')
              m.status = 'failed'
              m.leaseValid = false
            } else {
              expect(f.result).toBe('refused')
            }
          } else if (op.k === 'release') {
            const token = tokenOf(op)
            const [{ r }] = await tx`select public.release_image_processing(${id}, ${token}::uuid) as r`
            if (m.status === 'pending' && token === m.token) {
              expect(r.result).toBe('released')
              m.leaseValid = false
            } else {
              expect(r.result).toBe('no_op')
            }
          } else {
            // time passes: the lease of the current holder runs out
            await tx`update public.images set processing_lease_until = now() - interval '1 second' where image_id = ${id} and processing_lease_until is not null`
            m.leaseValid = false
          }

          // invariants after every step
          const s = await state()
          expect(s.status).toBe(m.status)
          expect(s.processing_token ?? null).toBe(m.token)
          if (s.has_lease) expect(s.within, 'a lease ends at most 3 minutes after its grant').toBe(true)
          if (m.status === 'pending') expect(s.valid === true, 'lease validity').toBe(m.leaseValid)
          else expect(s.valid === true && m.status === 'failed', 'a failed image holds no valid lease').toBe(false)
          expect(m.activations).toBeLessThanOrEqual(1)
        }

        // end state: never stuck or mixed
        const s = await state()
        const slots = await slotCounts()
        if (m.status === 'active') {
          expect(s.storage_path).toBe(`${id}/${m.token}.webp`)
          expect(slots).toEqual([{ slot_state: 'active', n: 1 }])
        } else if (m.status === 'pending') {
          expect(s.storage_path).toBeNull()
          expect(slots).toEqual([{ slot_state: 'reserved', n: 1 }])
          // retryable: once the lease is over a new processor can claim
          await tx`update public.images set processing_lease_until = now() - interval '1 second' where image_id = ${id}`
          const [{ c }] = await tx`select public.claim_image_processing(${id}) as c`
          expect(c.result).toBe('claimed')
        } else {
          expect(s.storage_path).toBeNull()
          expect(slots).toEqual([])
          const [{ n }] = await tx`select count(*)::int as n from public.storage_deletion_queue where image_id = ${id} and job_type = 'image_purge' and done_at is null`
          expect(n).toBe(1)
        }
      })
    }), { numRuns: 60 })
  }, 300_000)
})

// ===========================================================================================
// Concurrency scripts (real connections, committed rows, real Storage and Edge Functions)
// ===========================================================================================

const ROUNDS = 8

describe('image races over separate connections (task 18.11 a, b, f)', () => {
  const outcomes = new Map<string, number>()
  const tally = (key: string) => outcomes.set(key, (outcomes.get(key) ?? 0) + 1)

  // Prepares a claimed upload with a raw file and a file at {id}/{token}.webp, like a processor
  // that is just about to call activate_image.
  async function claimedUpload(owner: string, pin: string) {
    const { imageId, rawPath } = await reserve(owner, pin)
    await putObject('uploads-raw', rawPath, makePng(), 'image/png')
    const { token, path } = await claim(imageId)
    await putObject('pin-images', path, FAKE_WEBP, 'image/webp')
    return { imageId, token, path }
  }
  const activate = (imageId: string, token: string, path: string) => async (tx: postgres.TransactionSql) =>
    (await tx`select public.activate_image(${imageId}, ${token}::uuid, ${path}) as r`)[0].r as { result: string }

  async function assertRetiredOnce(imageId: string, activation: { result: string }, label: string) {
    expect(['activated', 'refused', 'slot_gone'], `${label}: activation result`).toContain(activation.result)
    tally(`${label}: activation ${activation.result}`)
    const [img] = await sql`select status, blocked_reason, storage_path from public.images where image_id = ${imageId}`
    expect(img.status, 'final status').toBe('blocked')
    expect(img.blocked_reason).toBe('uploader')
    expect(img.storage_path, 'storage_path is set only when the activation won').toBe(activation.result === 'activated' ? `${imageId}/${(await sql`select processing_token from public.images where image_id = ${imageId}`)[0].processing_token}.webp` : null)
    const slots = await sql`select pin_id from public.pin_images where image_id = ${imageId}`
    expect(slots, 'no slot for a retired image').toHaveLength(0)
    const [{ n }] = await sql`select count(*)::int as n from public.storage_deletion_queue where image_id = ${imageId} and job_type = 'image_purge' and done_at is null`
    expect(n, 'open image_purge job').toBe(1)
    expect((await objectsOf([imageId])).length, 'files exist until the final pass').toBeGreaterThan(0)
    await finalPass([imageId])
    const [after] = await sql`select status, raw_path from public.images where image_id = ${imageId}`
    expect(after.status).toBe('deleted')
    expect(after.raw_path).toBeNull()
  }

  // Validates: Requirements 16.3, 19.6, 19.8, 19.11, 29.4
  it('(a) activate_image in parallel with delete_image_everywhere ends consistent and leaves no orphan file', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const owner = await sqlUser('a')
      const pin = await committedPin(owner)
      const { imageId, token, path } = await claimedUpload(owner, pin)
      const results = fulfilled(await race<{ result: string } | null>([
        { run: activate(imageId, token, path) },
        { prepare: asOwner(owner), run: async (tx) => { await tx`select public.delete_image_everywhere(${imageId})`; return null } },
      ]))
      await assertRetiredOnce(imageId, results[0] as { result: string }, '(a)')
    }
  }, 180_000)

  // Validates: Requirements 16.3, 19.6, 19.8, 29.4
  it('(b) activate_image in parallel with delete_own_pin ends consistent and leaves no orphan file', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const owner = await sqlUser('b')
      const pin = await committedPin(owner)
      const { imageId, token, path } = await claimedUpload(owner, pin)
      const results = fulfilled(await race<{ result: string } | null>([
        { run: activate(imageId, token, path) },
        { prepare: asOwner(owner), run: async (tx) => { await tx`select public.delete_own_pin(${pin})`; return null } },
      ]))
      const [{ n }] = await sql`select count(*)::int as n from public.pins where pin_id = ${pin}`
      expect(n, 'the pin is gone').toBe(0)
      await assertRetiredOnce(imageId, results[0] as { result: string }, '(b)')
    }
  }, 180_000)

  // Validates: Requirements 16.3, 19.6, 19.11 (parallel with favouriting)
  it('(f) favourite_pin in parallel with delete_image_everywhere never leaves a reference', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const owner = await sqlUser('f-o')
      const fan = await sqlUser('f-f')
      const pin = await committedPin(owner)
      const [{ id: imageId }] = await sql`select tests.add_active_image(${pin}, ${owner}) as id`
      trackedImages.add(imageId as string)
      const results = await race<unknown>([
        { prepare: asOwner(fan), run: async (tx) => (await tx`select public.favorite_pin(${pin}) as id`)[0].id },
        { prepare: asOwner(owner), run: async (tx) => { await tx`select public.delete_image_everywhere(${imageId})`; return null } },
      ])
      expect(results[1].status, 'removal').toBe('fulfilled')
      tally(`(f): favourite ${results[0].status}`)
      const refs = await sql`select pin_id from public.pin_images where image_id = ${imageId}`
      expect(refs, 'no pin references the image, copies included').toHaveLength(0)
      const [img] = await sql`select status, blocked_reason from public.images where image_id = ${imageId}`
      expect(img.status).toBe('blocked')
      expect(img.blocked_reason).toBe('uploader')
      // and favouriting afterwards does not resurrect it
      const existing = await sql`select pin_id from public.pins where owner_id = ${fan} and original_pin_id = ${pin}`
      const copy = existing.length
        ? existing[0].pin_id as string
        : await sql.begin(async (tx) => {
          await tx`select tests.authenticate_as(${fan}::uuid)`
          return (await tx`select public.favorite_pin(${pin}) as id`)[0].id as string
        })
      expect(await sql`select 1 from public.pin_images where pin_id = ${copy}`).toHaveLength(0)
    }
    console.info('image race outcomes:', Object.fromEntries(outcomes))
  }, 180_000)
})

// ---- scripts with the real Edge Functions -----------------------------------------------------
type ApiUser = { id: string; token: string }

async function makeApiUser(label: string): Promise<ApiUser> {
  const email = `races-${label}-${Date.now().toString(36)}-${randomUUID().slice(0, 8)}@example.test`
  const password = `pw-${randomUUID()}`
  const created = await call('/auth/v1/admin/users', { method: 'POST', token: stack().SERVICE, json: { email, password, email_confirm: true, user_metadata: { username: `rc_${randomUUID().replace(/-/g, '').slice(0, 12)}` } } })
  expect(created.status, `admin create user: ${created.body.toString('utf8')}`).toBe(200)
  const id = jsonOf(created).id as string
  committedUsers.add(id)
  const login = await call('/auth/v1/token?grant_type=password', { method: 'POST', json: { email, password } })
  expect(login.status, 'sign in').toBe(200)
  return { id, token: jsonOf(login).access_token as string }
}
async function apiPin(user: ApiUser): Promise<string> {
  const r = await call('/rest/v1/rpc/create_pin', { method: 'POST', token: user.token, json: { p_name: 'Race', p_latitude: 57.5, p_longitude: 15.5, p_permit_required: 'yes', p_visibility: 'private' } })
  expect(r.status, r.body.toString('utf8')).toBe(200)
  return jsonOf(r) as string
}
/** request-upload plus the signed raw upload, as the web client does. */
async function apiUpload(user: ApiUser, pin: string): Promise<string> {
  const png = makePng()
  const r = await call('/functions/v1/request-upload', { method: 'POST', token: user.token, json: { pin_id: pin, content_type: 'image/png', byte_size: png.length } })
  expect(r.status, r.body.toString('utf8')).toBe(200)
  const j = jsonOf(r) as { image_id: string; path: string; token: string }
  trackedImages.add(j.image_id)
  const form = new FormData()
  form.append('cacheControl', '3600')
  form.append('', new Blob([png as unknown as ArrayBuffer], { type: 'image/png' }))
  const up = await call(`/storage/v1/object/upload/sign/uploads-raw/${j.path}?token=${encodeURIComponent(j.token)}`, { method: 'PUT', form })
  expect(up.status, up.body.toString('utf8')).toBe(200)
  return j.image_id
}
const processUpload = (user: ApiUser, imageId: string) =>
  call('/functions/v1/process-upload', { method: 'POST', token: user.token, json: { image_id: imageId } })

describe('real Edge Function scripts (task 18.11 c, d, e)', () => {
  // Validates: Requirements 17.23, 17.24, 17.25, 29.4
  it('(c) two parallel process-upload calls on one image activate it exactly once', async () => {
    const user = await makeApiUser('c')
    for (let round = 0; round < ROUNDS; round++) {
      const pin = await apiPin(user)
      const imageId = await apiUpload(user, pin)
      const [a, b] = await Promise.all([processUpload(user, imageId), processUpload(user, imageId)])
      const bodies = [a, b].map((r) => ({ status: r.status, body: jsonOf(r) as { status?: string; error?: string } }))
      for (const r of bodies) {
        const ok = (r.status === 200 && r.body.status === 'active') || (r.status === 409 && r.body.error === 'processing_in_progress')
        expect(ok, `unexpected answer ${r.status} ${JSON.stringify(r.body)}`).toBe(true)
      }
      expect(bodies.some((r) => r.status === 200), 'one call activated the image').toBe(true)
      const [img] = await sql`select status, storage_path, processing_token from public.images where image_id = ${imageId}`
      expect(img.status).toBe('active')
      expect(img.storage_path).toBe(`${imageId}/${img.processing_token}.webp`)
      const objs = (await objectsOf([imageId])).filter((o) => o.bucket === 'pin-images')
      expect(objs.map((o) => o.name), 'exactly one processed object').toEqual([img.storage_path])
      expect(await sql`select slot_state from public.pin_images where image_id = ${imageId}`).toEqual([{ slot_state: 'active' }])
      const [{ n }] = await sql`select count(*)::int as n from public.storage_deletion_queue where image_id = ${imageId} and job_type = 'raw_cleanup'`
      expect(n, 'one raw_cleanup job').toBe(1)
    }
  }, 300_000)

  // Validates: Requirements 17.24, 17.25, 17.26, 17.28, 20.10, 29.4, 29.5
  it('(d) a run that crashed after claiming blocks retries until the lease ends, then a new token wins; the stale file is reconciled', async () => {
    const user = await makeApiUser('d')
    for (let round = 0; round < ROUNDS; round++) {
      const pin = await apiPin(user)
      const imageId = await apiUpload(user, pin)
      // the crashed processor: claimed, maybe wrote its file, never reported back
      const first = await claim(imageId)
      await putObject('pin-images', first.path, FAKE_WEBP, 'image/webp')

      const blocked = await processUpload(user, imageId)
      expect(blocked.status, blocked.body.toString('utf8')).toBe(409)
      expect(jsonOf(blocked).error).toBe('processing_in_progress')
      const [held] = await sql`select status, processing_token, processing_lease_until > now() as valid from public.images where image_id = ${imageId}`
      expect(held).toMatchObject({ status: 'pending', processing_token: first.token, valid: true })

      if (round % 2 === 0) {
        await sql`update public.images set processing_lease_until = now() - interval '1 second' where image_id = ${imageId}`
      } else {
        const [{ r }] = await sql`select public.release_image_processing(${imageId}, ${first.token}::uuid) as r`
        expect(r.result).toBe('released')
      }

      const retry = await processUpload(user, imageId)
      expect(retry.status, retry.body.toString('utf8')).toBe(200)
      const [img] = await sql`select status, storage_path, processing_token from public.images where image_id = ${imageId}`
      expect(img.status).toBe('active')
      expect(img.processing_token).not.toBe(first.token)
      expect(img.storage_path).toBe(`${imageId}/${img.processing_token}.webp`)
      expect(img.storage_path).not.toBe(first.path)

      // the crashed processor wakes up late: refused, its file never becomes the active path
      const [{ late }] = await sql`select public.activate_image(${imageId}, ${first.token}::uuid, ${first.path}) as late`
      expect(late.result).toBe('refused')
      expect((await sql`select storage_path from public.images where image_id = ${imageId}`)[0].storage_path).toBe(img.storage_path)

      // daily reconciliation (rolled back, so it touches nothing else): the stale file is an artifact
      await withRollback(async (tx) => {
        const aged = await tx`update storage.objects set created_at = now() - interval '25 hours'
                               where bucket_id = 'pin-images' and name = ${first.path} returning name`
        expect(aged, 'stale object exists').toHaveLength(1)
        await tx`select private.reconcile_storage()`
        const jobs = await tx`select object_path from public.storage_deletion_queue
                               where image_id = ${imageId} and job_type = 'artifact_cleanup' and done_at is null`
        expect(jobs.map((j) => j.object_path)).toEqual([first.path])
        // the worker would accept it, and never the active file
        await tx`update public.storage_deletion_queue set next_attempt_at = now() - interval '1 day', final_pass_after = now() - interval '1 minute'
                  where image_id = ${imageId} and job_type = 'artifact_cleanup'`
        const claimed = (await tx`select * from public.claim_deletion_jobs(100)`).filter((j) => j.image_id === imageId && j.job_type === 'artifact_cleanup')
        expect(claimed).toHaveLength(1)
        expect(claimed[0]).toMatchObject({ precondition_ok: true, pin_object: first.path })
        expect(claimed[0].pin_object).not.toBe(img.storage_path)
      })
    }
  }, 300_000)

  async function failedImages(count: number, withObjects: boolean) {
    const owner = await sqlUser('e')
    const pin = await committedPin(owner)
    const ids: string[] = []
    for (let i = 0; i < count; i++) {
      const { imageId, rawPath } = await reserve(owner, pin)
      const { token, path } = await claim(imageId)
      if (withObjects) {
        await putObject('uploads-raw', rawPath, makePng(), 'image/png')
        await putObject('pin-images', path, FAKE_WEBP, 'image/webp')
      }
      const [{ f }] = await sql`select public.fail_image(${imageId}, ${token}::uuid) as f`
      expect(f.result).toBe('failed')
      ids.push(imageId)
    }
    await makeDue(ids)
    return ids
  }

  // Validates: Requirements 20.2, 29.4
  it('(e1) two parallel claim_deletion_jobs calls never return the same job', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const ids = await failedImages(6, false)
      const claim100 = (tx: postgres.TransactionSql) => tx`select * from public.claim_deletion_jobs(100)`
      const [x, y] = fulfilled(await race([{ run: claim100 }, { run: claim100 }]))
      const all = [...x, ...y]
      // put back anything that belongs to other data (nothing is expected)
      for (const j of all.filter((r) => !ids.includes(r.image_id))) {
        await sql`update public.storage_deletion_queue set locked_until = null, lock_token = null, attempts = attempts - 1 where job_id = ${j.job_id}`
      }
      const mine = all.filter((r) => ids.includes(r.image_id))
      const jobIds = mine.map((r) => r.job_id as string)
      expect(new Set(jobIds).size, 'a job was returned twice').toBe(jobIds.length)
      expect(jobIds.length, 'every due job is claimed once').toBe(ids.length)
      expect(new Set(mine.map((r) => r.lock_token)).size).toBe(mine.length)
      const rows = await sql`select attempts from public.storage_deletion_queue where image_id = any(${ids}::uuid[]) and job_type = 'image_purge'`
      expect(rows.every((r) => r.attempts === 1)).toBe(true)
    }
  }, 180_000)

  // Validates: Requirements 20.1, 20.2, 20.3, 29.4
  it('(e2) two parallel storage-worker runs delete each object once and complete each job once', async () => {
    for (let round = 0; round < 3; round++) {
      const ids = await failedImages(6, true)
      expect((await objectsOf(ids)).length, 'objects before').toBe(12)
      // The worker accepts the secret key on the apikey header only (not the legacy service_role JWT).
      const { SECRET } = stack()
      const runs = await Promise.all([0, 1].map(() => call('/functions/v1/storage-worker', { method: 'POST', headers: { apikey: SECRET }, json: {} })))
      const counts = runs.map((r) => { expect(r.status, r.body.toString('utf8')).toBe(200); return jsonOf(r) as Record<string, number> })
      expect(counts.reduce((s, c) => s + c.failed + c.stale + c.refused, 0), JSON.stringify(counts)).toBe(0)
      const jobs = await sql`select job_id, attempts, done_at from public.storage_deletion_queue where image_id = any(${ids}::uuid[])`
      expect(jobs).toHaveLength(ids.length)
      for (const j of jobs) {
        expect(j.attempts, 'claimed once').toBe(1)
        expect(j.done_at, 'completed').not.toBeNull()
      }
      expect(await objectsOf(ids), 'objects after').toEqual([])
      const imgs = await sql`select status, raw_path from public.images where image_id = any(${ids}::uuid[])`
      expect(imgs.every((i) => i.status === 'deleted' && i.raw_path === null)).toBe(true)
    }
  }, 300_000)
})
