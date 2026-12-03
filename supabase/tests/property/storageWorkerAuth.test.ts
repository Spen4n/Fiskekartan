/// <reference types="node" />
// Authentication of the storage-worker Edge Function under the Supabase API key model
// (sb_publishable_ / sb_secret_), and the pg_cron tick that calls it.
//
// The worker (verify_jwt = false) accepts only the project's default secret key on the `apikey`
// header. Everything else must be rejected with 401 BEFORE any database call: no key, a wrong key,
// the publishable key, the legacy service_role JWT, and the secret key on `Authorization`.
// Rejected calls must not claim a job (attempts stay 0). A valid call deletes the objects and
// completes the job; so does private.storage_worker_tick() with the key from the Vault.
//
// Runs only against the disposable FL5 stack (scripts/New-FL5TestStack.ps1; its setup script
// fills the Vault). Skipped unless both variables are set:
//   FL5_TEST_DB_URL=postgresql://postgres:postgres@127.0.0.1:55322/postgres
//   FL5_TEST_STACK=<the test directory printed by New-FL5TestStack.ps1>
// Keys are read at runtime from `supabase status -o env`, held in memory and never printed.
// The one-minute cron tick is switched off for the file (it would claim the jobs under test).
import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { disposableStackKeys } from './disposableHttpClients.ts'
import { openFl5Lab } from './fl5Lab.ts'

const connection = process.env.FL5_TEST_DB_URL
const workdir = process.env.FL5_TEST_STACK

describe.skipIf(!connection || !workdir)('storage-worker authentication (API key model)', () => {
  let sql: Awaited<ReturnType<typeof openFl5Lab>>
  let keys: ReturnType<typeof disposableStackKeys>
  let admin: ReturnType<typeof createClient>
  let workerUrl: string
  let cron: { id: number; wasActive: boolean } | null = null
  const users: string[] = []
  const images: string[] = []

  beforeAll(async () => {
    sql = await openFl5Lab(connection!)
    keys = disposableStackKeys(workdir!)
    workerUrl = `${keys.apiUrl}/functions/v1/storage-worker`
    // supabase-js accepts the sb_secret_ key as the service key (no JWT involved).
    admin = createClient(keys.apiUrl, keys.secretKey, keys.clientOptions)
    const [job] = await sql`select jobid, active from cron.job where jobname = 'storage-worker-tick'`
    if (job) {
      cron = { id: Number(job.jobid), wasActive: job.active as boolean }
      await sql`select cron.alter_job(${cron.id}::bigint, active := false)`
    }
  })

  afterAll(async () => {
    try {
      // Only Storage objects and accounts are removed; queue, image and pin rows are append-only by
      // design and go away with the disposable stack (stopped with --no-backup).
      const names = images.length
        ? await sql`select bucket_id, name from storage.objects
            where (bucket_id = 'pin-images' and split_part(name, '/', 1) = any(${images}::text[]))
               or (bucket_id = 'uploads-raw' and split_part(name, '/', 2) = any(${images}::text[]))`
        : []
      for (const bucket of ['pin-images', 'uploads-raw']) {
        const list = names.filter((n) => n.bucket_id === bucket).map((n) => n.name as string)
        if (list.length) await admin.storage.from(bucket).remove(list)
      }
      if (users.length) await sql`delete from auth.users where id = any(${users}::uuid[])`
    } finally {
      try {
        if (cron?.wasActive) await sql`select cron.alter_job(${cron.id}::bigint, active := true)`
      } finally {
        await sql?.end()
      }
    }
  })

  const objectsOf = async (imageId: string) =>
    (await sql`select bucket_id, name from storage.objects
       where (bucket_id = 'pin-images' and split_part(name, '/', 1) = ${imageId})
          or (bucket_id = 'uploads-raw' and split_part(name, '/', 2) = ${imageId})`).length

  // A failed image with its raw file and processed file in Storage and one due image_purge job.
  async function dueJob() {
    const [{ id: owner }] = await sql`select tests.create_user(${`swauth-${randomUUID()}@example.test`}) as id`
    users.push(owner as string)
    const pin = await sql.begin(async (tx) => {
      await tx`select tests.authenticate_as(${owner}::uuid)`
      return (await tx`select public.create_pin('Worker auth', 57, 15, 'yes', null, null, 'public') as id`)[0].id as string
    })
    const reserved = await sql.begin(async (tx) => {
      await tx`select tests.authenticate_as(${owner}::uuid)`
      return (await tx`select * from public.request_upload(${pin}, 'image/png', 100)`)[0]
    })
    const imageId = reserved.image_id as string
    images.push(imageId)
    const [{ c }] = await sql`select public.claim_image_processing(${imageId}) as c`
    expect(c.result).toBe('claimed')
    const up1 = await admin.storage.from('uploads-raw').upload(reserved.raw_path as string, new Uint8Array([1, 2, 3]), { contentType: 'image/png' })
    expect(up1.error, 'secret key can write Storage').toBeNull()
    const up2 = await admin.storage.from('pin-images').upload(`${imageId}/${c.token}.webp`, new Uint8Array([1, 2, 3]), { contentType: 'image/webp' })
    expect(up2.error).toBeNull()
    const [{ f }] = await sql`select public.fail_image(${imageId}, ${c.token}::uuid) as f`
    expect(f.result).toBe('failed')
    await sql`update public.storage_deletion_queue
                 set next_attempt_at = now() - interval '1 day', final_pass_after = now() - interval '1 minute', locked_until = null
               where image_id = ${imageId} and done_at is null`
    expect(await objectsOf(imageId)).toBe(2)
    return imageId
  }
  const jobState = async (imageId: string) =>
    (await sql`select attempts, done_at, locked_until from public.storage_deletion_queue where image_id = ${imageId}`)

  async function callWorker(headers: Record<string, string>, method = 'POST') {
    const res = await fetch(workerUrl, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: method === 'POST' ? '{}' : undefined })
    const text = await res.text()
    let body: unknown = null
    try { body = JSON.parse(text) } catch { /* gateway text */ }
    return { status: res.status, body: body as Record<string, number | string> | null }
  }

  it('rejects every call without the secret key on apikey, and no job is claimed', async () => {
    const imageId = await dueJob()
    const { secretKey, publishableKey, legacyServiceRoleKey, anonKey } = keys
    const wrongSecret = 'sb_secret_' + randomUUID().replaceAll('-', '')
    const attempts: Array<[string, Record<string, string>]> = [
      ['no key at all', {}],
      ['wrong secret key', { apikey: wrongSecret }],
      ['publishable key on apikey', { apikey: publishableKey }],
      ['publishable key on apikey and on Authorization', { apikey: publishableKey, Authorization: `Bearer ${publishableKey}` }],
      ['legacy service_role JWT on Authorization (publishable apikey)', { apikey: publishableKey, Authorization: `Bearer ${legacyServiceRoleKey}` }],
      ['legacy service_role JWT on Authorization only', { Authorization: `Bearer ${legacyServiceRoleKey}` }],
      ['legacy service_role JWT on apikey', { apikey: legacyServiceRoleKey }],
      ['legacy anon JWT on apikey', { apikey: anonKey }],
      ['secret key on Authorization only', { Authorization: `Bearer ${secretKey}` }],
      ['secret key on Authorization with publishable apikey', { apikey: publishableKey, Authorization: `Bearer ${secretKey}` }],
    ]
    for (const [label, headers] of attempts) {
      const r = await callWorker(headers)
      expect(r.status, label).toBe(401)
    }
    // The function itself (not only the gateway) answers the publishable and Bearer cases.
    const functionAnswers: Array<Record<string, string>> = [{ apikey: publishableKey }, { apikey: publishableKey, Authorization: `Bearer ${secretKey}` }]
    for (const headers of functionAnswers) {
      expect((await callWorker(headers)).body).toEqual({ error: 'unauthorized' })
    }
    const [job] = await jobState(imageId)
    expect(job.attempts, 'a rejected call must not claim the job').toBe(0)
    expect(job.done_at).toBeNull()
    expect(job.locked_until).toBeNull()
    expect(await objectsOf(imageId), 'objects untouched').toBe(2)
  }, 120_000)

  it('rejects a wrong method before doing any work and accepts the secret key only with POST', async () => {
    const r = await callWorker({ apikey: keys.secretKey }, 'GET')
    expect(r.status).toBe(405)
  })

  it('a valid secret key on apikey runs the worker: objects deleted, job done', async () => {
    const imageId = await dueJob()
    const r = await callWorker({ apikey: keys.secretKey })
    expect(r.status, JSON.stringify(r.body)).toBe(200)
    expect(r.body?.claimed).toBeGreaterThanOrEqual(1)
    expect(r.body?.failed).toBe(0)
    const [job] = await jobState(imageId)
    expect(job.done_at, 'job completed').not.toBeNull()
    expect(await objectsOf(imageId), 'objects deleted').toBe(0)
  }, 120_000)

  it('private.storage_worker_tick() sends the Vault key on apikey and completes the job', async () => {
    const imageId = await dueJob()
    await sql`select private.storage_worker_tick()`
    const deadline = Date.now() + 60_000
    let done = false
    while (Date.now() < deadline && !done) {
      await new Promise((r) => setTimeout(r, 1_000))
      done = (await jobState(imageId))[0].done_at !== null
    }
    expect(done, 'the tick completed the job within 60 s').toBe(true)
    expect(await objectsOf(imageId)).toBe(0)
    // pg_net keeps no request with the key once it is sent, and no response echoes it.
    const [{ queued }] = await sql`select count(*)::int as queued from net.http_request_queue where headers ? 'apikey'`
    expect(queued, 'no request with the key left in the queue').toBe(0)
    const [{ leaked }] = await sql`select count(*)::int as leaked from net._http_response
      where position(${keys.secretKey} in coalesce(content, '') || coalesce(headers::text, '')) > 0`
    expect(leaked, 'no stored response contains the key').toBe(0)
  }, 120_000)

  it('keeps the net schema out of the REST API', async () => {
    const res = await fetch(`${keys.apiUrl}/rest/v1/http_request_queue?select=id`, {
      headers: { apikey: keys.publishableKey, 'Accept-Profile': 'net' },
    })
    expect([404, 406]).toContain(res.status)
  })
})
