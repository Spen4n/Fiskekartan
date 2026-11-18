/// <reference types="node" />
import { execSync } from 'node:child_process'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { sql, withRollback } from './harness.ts'

// PV-9 / D-23: a direct Supabase Auth API email change is rejected (Requirement 3.11, 29.23).
let api = ''
let key = ''

beforeAll(() => {
  const raw = execSync('npx supabase status -o json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  const status = JSON.parse(raw.slice(raw.indexOf('{')))
  api = status.API_URL
  key = status.ANON_KEY ?? status.PUBLISHABLE_KEY
  if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(api)) throw new Error('local stack only')
})

afterAll(async () => {
  await sql.end()
})

describe('email change blocking', () => {
  it('rejects updateUser({ email }) with a valid session and stores nothing', async () => {
    const headers = { apikey: key, 'Content-Type': 'application/json' }
    const email = `pv9-${Date.now()}@example.test`
    const password = 'Pv9-test-password-1'
    try {
      const signup = await fetch(`${api}/auth/v1/signup`, { method: 'POST', headers, body: JSON.stringify({ email, password, data: { username: `pv9_${Date.now() % 1e9}` } }) })
      expect(signup.status).toBe(200)
      await sql`update auth.users set email_confirmed_at = now() where email = ${email}`
      const login = await fetch(`${api}/auth/v1/token?grant_type=password`, { method: 'POST', headers, body: JSON.stringify({ email, password }) })
      expect(login.status).toBe(200)
      const { access_token } = (await login.json()) as { access_token: string }

      const change = await fetch(`${api}/auth/v1/user`, {
        method: 'PUT',
        headers: { ...headers, Authorization: `Bearer ${access_token}` },
        body: JSON.stringify({ email: `changed-${email}` }),
      })
      expect(change.ok).toBe(false)

      const [row] = await sql`select email, coalesce(email_change, '') as email_change from auth.users where email = ${email}`
      expect(row).toEqual({ email, email_change: '' })
    } finally {
      await sql`delete from auth.users where email = ${email}`
    }
  })

  it('still lets Auth confirm an account and clear a pending change', async () => {
    await withRollback(async (tx) => {
      const [{ id }] = await tx`select tests.create_user(${'pv9-confirm@example.test'}, false) as id`
      await tx`update auth.users set email_confirmed_at = now(), email_change = '' where id = ${id}`
      const [row] = await tx`select email_confirmed_at is not null as confirmed from auth.users where id = ${id}`
      expect(row.confirmed).toBe(true)
    })
  })})