import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSupabasePinSettingsBackend } from '../../../src/pins/pinSettingsApi.ts'
import { disposableHttpClients } from './disposableHttpClients.ts'
import { openFl5Lab } from './fl5Lab.ts'

const connection = process.env.FL5_TEST_DB_URL, workdir = process.env.FL5_TEST_STACK
describe.skipIf(!connection || !workdir)('FL6 preferences on the isolated Supabase Auth and PostgREST stack', () => {
  let sql: Awaited<ReturnType<typeof openFl5Lab>>
  beforeAll(async () => { sql = await openFl5Lab(connection!) })
  afterAll(async () => { if (sql) await sql.end() })

  it('persists after sign-out on another client and isolates both member and guest access', async () => {
    const { account, publicClient } = disposableHttpClients(workdir!)
    const first = await account(), other = await account()
    const original = createSupabasePinSettingsBackend(first.client)
    const signal = new AbortController().signal
    expect(await original.readDefaultVisibility(first.id, signal)).toBe('private')
    await original.saveDefaultVisibility(first.id, 'public')
    expect((await first.client.auth.signOut()).error).toBeNull()

    const secondClient = publicClient()
    expect((await secondClient.auth.signInWithPassword(first.credentials)).error).toBeNull()
    const second = createSupabasePinSettingsBackend(secondClient)
    expect(await second.readDefaultVisibility(first.id, signal)).toBe('public')
    const stranger = createSupabasePinSettingsBackend(other.client)
    const guest = createSupabasePinSettingsBackend(publicClient())
    for (const unauthorized of [stranger, guest]) {
      await expect(unauthorized.readDefaultVisibility(first.id, signal)).rejects.toThrow()
      await expect(unauthorized.saveDefaultVisibility(first.id, 'private')).rejects.toThrow()
    }
    expect(await second.readDefaultVisibility(first.id, signal)).toBe('public')
    expect(await stranger.readDefaultVisibility(other.id, signal)).toBe('private')
  })
})
