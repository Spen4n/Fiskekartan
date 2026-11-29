/// <reference types="node" />
import { execFileSync } from 'node:child_process'
import { createHmac, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createModerationApi } from '../../../src/moderation/moderationApi.ts'
import { openFl5Lab } from './fl5Lab.ts'

const connection = process.env.FL5_TEST_DB_URL, workdir = process.env.FL5_TEST_STACK
const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }

// Use only the ephemeral secret returned when THIS test enrolls its own disposable user.
function testAuthenticator(secret: string) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  const bits = [...secret.toUpperCase().replace(/=+$/, '')].map(c => {
    const value = alphabet.indexOf(c)
    if (value < 0) throw new Error('Invalid test factor')
    return value.toString(2).padStart(5, '0')
  }).join('')
  const key = Buffer.from(bits.match(/[01]{8}/g)!.map(byte => parseInt(byte, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)))
  const digest = createHmac('sha1', key).update(counter).digest()
  return String((digest.readUInt32BE(digest[digest.length - 1] & 15) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}
describe.skipIf(!connection || !workdir)('signed HTTP sessions on the disposable FL5 stack', () => {
  let sql: Awaited<ReturnType<typeof openFl5Lab>>
  beforeAll(async () => { sql = await openFl5Lab(connection!) })
  afterAll(async () => { if (sql) await sql.end() })
  it('supports guest intake, MFA step-up, review, and immediate live-role revocation', async () => {
    const config = readFileSync(resolve(workdir!, 'supabase/config.toml'), 'utf8')
    if (!/^project_id\s*=\s*"fl5-test-[a-z0-9-]+"\s*$/m.test(config)) throw new Error('Unexpected FL5 project ID')
    let output: string
    try {
      output = execFileSync(process.execPath, [resolve('node_modules/supabase/dist/supabase.js'), '--workdir', workdir!, 'status', '-o', 'env'],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    } catch { throw new Error('Could not read isolated local stack settings') }
    const env = Object.fromEntries(output.split(/\r?\n/).flatMap(line => {
      const match = /^([A-Z_]+)="([^"]*)"$/.exec(line)
      return match ? [[match[1], match[2]]] : []
    }))
    if (!/^http:\/\/(?:localhost|127\.0\.0\.1):55321\/?$/.test(env.API_URL) || !env.ANON_KEY || !env.SERVICE_ROLE_KEY)
      throw new Error('FL5 HTTP tests require local credentials on port 55321')
    const service = createClient(env.API_URL, env.SERVICE_ROLE_KEY, options)
    const guest = createModerationApi(createClient(env.API_URL, env.ANON_KEY, options))
    async function account() {
      const tag = randomUUID().replaceAll('-', '').slice(0, 12), email = 'fl5-' + tag + '@example.test', password = randomUUID()
      const { data, error } = await service.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { username: 'Lab_' + tag } })
      if (error || !data.user) throw new Error('Disposable account creation failed')
      const client = createClient(env.API_URL, env.ANON_KEY, options)
      if ((await client.auth.signInWithPassword({ email, password })).error) throw new Error('Disposable sign-in failed')
      return { id: data.user.id, client, api: createModerationApi(client) }
    }
    const owner = await account(), staff = await account()
    const { data: pin, error } = await owner.client.rpc('create_pin', { p_name: 'FL5 HTTP fixture', p_latitude: 53.9, p_longitude: -32, p_permit_required: 'no', p_visibility: 'public' })
    if (error || !pin) throw new Error('Disposable spot creation failed')
    await guest.report(pin, null, 'privacy', 'Guest observation', true, new AbortController().signal)
    await owner.api.report(pin, null, 'other', 'Member observation', false, new AbortController().signal)
    await expect(guest.list('', null)).rejects.toBeTruthy()
    await expect(owner.api.list('', null)).rejects.toBeTruthy()
    const factor = await staff.api.enroll()
    await sql`select tests.make_admin(${staff.id})`
    expect(await staff.api.status()).toMatchObject({ role: 'admin', verified: false })
    await expect(staff.api.list('', null)).rejects.toBeTruthy()
    await staff.api.verify(factor.id, testAuthenticator(factor.secret))
    expect(await staff.api.status()).toMatchObject({ role: 'admin', verified: true })
    const [created] = await sql`select id from private.mod_cases where pin_id=${pin}`
    const detail = await staff.api.detail(Number(created.id), null)
    expect(detail.reports).toHaveLength(2)
    await staff.api.review(detail, 'dismiss', 'Test review')
    expect((await staff.api.detail(detail.id, null)).status).toBe('dismissed')
    await sql`delete from public.admin_users where user_id=${staff.id}`
    await expect(staff.api.detail(detail.id, null)).rejects.toBeTruthy()
  })
})
