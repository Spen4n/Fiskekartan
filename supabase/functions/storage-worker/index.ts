// Storage_Worker (accounts-and-pins task 18.4; Baseline 6.6, Requirement 20).
//
// Called every minute by pg_cron through pg_net (private.storage_worker_tick).
// Claims due deletion jobs, deletes the objects idempotently (a missing object counts as
// deleted) and reports each job back with finish, fail or refuse.
//
// Access: only a caller that presents the project's default SECRET key (sb_secret_...) on the
// pikey header may run it. verify_jwt is false in config.toml (see the comment there), so this
// check is the only gate. New API keys are not JWTs: a key on Authorization: Bearer is never
// accepted, and neither is a publishable key or a legacy service_role JWT. The key is read from
// the environment (_shared/keys.ts), never hard-coded. Keys, headers and signed URLs are never
// logged. No database call happens before the check succeeds.
import { createClient } from '@supabase/supabase-js'
import { secretKey } from '../_shared/keys.ts'

const BATCH_SIZE = 20
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const RAW_OBJECT = new RegExp(`^${UUID}/${UUID}$`)
const PIN_OBJECT = new RegExp(`^${UUID}/${UUID}\\.webp$`)
const PURGE_PREFIX = new RegExp(`^${UUID}/$`)

interface Job {
  job_id: number
  image_id: string
  job_type: 'raw_cleanup' | 'image_purge' | 'artifact_cleanup'
  lock_token: string
  attempts: number
  precondition_ok: boolean
  refusal_reason: string | null
  raw_object: string | null
  pin_object: string | null
  purge_prefix: string | null
}

async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
}

// Constant-time comparison of two secrets (compares their SHA-256 digests).
async function secretsMatch(given: string, expected: string): Promise<boolean> {
  const [a, b] = await Promise.all([sha256(given), sha256(expected)])
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i]
  return diff === 0
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

type Supabase = ReturnType<typeof createClient>

// Removes objects; Storage reports no error for objects that do not exist.
async function removeObjects(sb: Supabase, bucket: string, names: string[]): Promise<void> {
  for (let i = 0; i < names.length; i += 100) {
    const { error } = await sb.storage.from(bucket).remove(names.slice(i, i + 100))
    if (error) throw new Error(`remove from ${bucket} failed: ${error.message}`)
  }
}

// Deletes every object under "{image_id}/" in pin-images. Lists the folder again after
// each deletion round until it is empty (a round that deletes nothing is an error).
async function purgeFolder(sb: Supabase, bucket: string, prefix: string): Promise<number> {
  const folder = prefix.replace(/\/$/, '')
  let total = 0
  for (let round = 0; round < 50; round++) {
    const { data, error } = await sb.storage.from(bucket).list(folder, { limit: 100, offset: 0 })
    if (error) throw new Error(`list ${bucket} failed: ${error.message}`)
    // Only files directly in the folder are expected (processed files are flat).
    // Entries without an id are sub-folders: they are not deleted here.
    const names = (data ?? []).filter((o) => o.id !== null).map((o) => `${folder}/${o.name}`)
    if (names.length === 0) return total
    await removeObjects(sb, bucket, names)
    total += names.length
  }
  throw new Error('folder still not empty after 50 rounds')
}

async function runJob(sb: Supabase, job: Job): Promise<void> {
  // Defence in depth: the database already built these values, but a malformed one
  // must never reach Storage.
  if (job.raw_object !== null && !RAW_OBJECT.test(job.raw_object)) throw new Error('unexpected raw object name')
  if (job.pin_object !== null && !PIN_OBJECT.test(job.pin_object)) throw new Error('unexpected pin object name')
  if (job.purge_prefix !== null && !PURGE_PREFIX.test(job.purge_prefix)) throw new Error('unexpected purge prefix')

  if (job.raw_object !== null) await removeObjects(sb, 'uploads-raw', [job.raw_object])
  if (job.pin_object !== null) await removeObjects(sb, 'pin-images', [job.pin_object])
  if (job.purge_prefix !== null) await purgeFolder(sb, 'pin-images', job.purge_prefix)
}

Deno.serve(async (req) => {
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

  const url = Deno.env.get('SUPABASE_URL')
  const serviceKey = secretKey()
  if (!url || !serviceKey) return json(500, { error: 'not_configured' })
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' })

  const given = req.headers.get('apikey')
  if (!given || !(await secretsMatch(given, serviceKey))) return json(401, { error: 'unauthorized' })

  const sb = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })

  const { data, error } = await sb.rpc('claim_deletion_jobs', { p_limit: BATCH_SIZE })
  if (error) {
    console.error('claim_deletion_jobs failed', error.code)
    return json(500, { error: 'claim_failed' })
  }

  const counts = { claimed: 0, completed: 0, final_pass_pending: 0, refused: 0, failed: 0, stale: 0 }
  for (const job of (data ?? []) as Job[]) {
    counts.claimed++
    try {
      if (!job.precondition_ok) {
        await sb.rpc('refuse_deletion_job', {
          p_job_id: job.job_id, p_lock_token: job.lock_token, p_reason: job.refusal_reason ?? 'precondition violated',
        })
        counts.refused++
        continue
      }
      await runJob(sb, job)
      const { data: result, error: finishError } = await sb.rpc('finish_deletion_job', {
        p_job_id: job.job_id, p_lock_token: job.lock_token,
      })
      if (finishError) throw new Error(`finish_deletion_job failed: ${finishError.message}`)
      if (result === 'completed') counts.completed++
      else if (result === 'final_pass_pending') counts.final_pass_pending++
      else counts.stale++
    } catch (e) {
      console.error('job failed', job.job_id, job.job_type)
      counts.failed++
      await sb.rpc('fail_deletion_job', {
        p_job_id: job.job_id, p_lock_token: job.lock_token, p_error: errorText(e),
      })
    }
  }
  return json(200, counts)
})
