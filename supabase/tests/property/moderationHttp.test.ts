/// <reference types="node" />
import { createHmac } from 'node:crypto'
import { disposableHttpClients } from './disposableHttpClients.ts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createModerationApi } from '../../../src/moderation/moderationApi.ts'
import { openFl5Lab } from './fl5Lab.ts'

const connection = process.env.FL5_TEST_DB_URL, workdir = process.env.FL5_TEST_STACK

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
    const { account, publicClient } = disposableHttpClients(workdir!)
    const guest = createModerationApi(publicClient())
    const owner = await account(), staff = await account()
    const ownerApi = createModerationApi(owner.client), staffApi = createModerationApi(staff.client)
    const { data: pin, error } = await owner.client.rpc('create_pin', { p_name: 'FL5 HTTP fixture', p_latitude: 53.9, p_longitude: -32, p_permit_required: 'no', p_visibility: 'public' })
    if (error || !pin) throw new Error('Disposable spot creation failed')
    await guest.report(pin, null, 'privacy', 'Guest observation', true, new AbortController().signal)
    await ownerApi.report(pin, null, 'other', 'Member observation', false, new AbortController().signal)
    await expect(guest.list('', null)).rejects.toBeTruthy()
    await expect(ownerApi.list('', null)).rejects.toBeTruthy()
    const factor = await staffApi.enroll()
    await sql`select tests.make_admin(${staff.id})`
    expect(await staffApi.status()).toMatchObject({ role: 'admin', verified: false })
    await expect(staffApi.list('', null)).rejects.toBeTruthy()
    await staffApi.verify(factor.id, testAuthenticator(factor.secret))
    expect(await staffApi.status()).toMatchObject({ role: 'admin', verified: true })
    const [created] = await sql`select id from private.mod_cases where pin_id=${pin}`
    const detail = await staffApi.detail(Number(created.id), null)
    expect(detail.reports).toHaveLength(2)
    await staffApi.review(detail, 'dismiss', 'Test review')
    expect((await staffApi.detail(detail.id, null)).status).toBe('dismissed')
    await sql`delete from public.admin_users where user_id=${staff.id}`
    await expect(staffApi.detail(detail.id, null)).rejects.toBeTruthy()
  })
})
