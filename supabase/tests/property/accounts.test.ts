/// <reference types="node" />
import { execSync } from 'node:child_process'
import fc from 'fast-check'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { anyDesignLikeArb, validDesignArb } from '../../../src/pin-design/arbitraries.ts'
import { validatePinDesign } from '../../../src/pin-design/validatePinDesign.ts'
import { asUser, clearAuth, createUser, expectError, sql, withRollback } from './harness.ts'

afterAll(async () => {
  await sql.end()
})

const RUNS = 100

describe('step B database properties', () => {
  // Feature: accounts-and-pins, Property 2: TypeScript and SQL validators agree
  // Validates: Requirements 6.5, 6.6, 6.7
  it('Property 2: is_valid_pin_design agrees with validatePinDesign, and rejected values cannot be stored', async () => {
    await fc.assert(
      fc.asyncProperty(anyDesignLikeArb, async (value) => {
        const expected = validatePinDesign(value).ok
        await withRollback(async (tx) => {
          const [row] = await tx`select public.is_valid_pin_design(${JSON.stringify(value)}::text::jsonb) as ok`
          expect(row.ok).toBe(expected)
          const uid = await createUser(tx, 'p2@example.test')
          await asUser(tx, uid)
          const write = tx`update public.user_pin_designs set design_data = ${JSON.stringify(value)}::text::jsonb where user_id = ${uid}`
          if (expected) await write
          else expect((await expectError(() => write)).code).toBe('23514')
        })
      }),
      { numRuns: RUNS },
    )
  })

  // Feature: accounts-and-pins, Property 3: Pin design round trip (store and read back)
  // Validates: Requirements 6.11
  it('Property 3: a stored design reads back unchanged', async () => {
    await fc.assert(
      fc.asyncProperty(validDesignArb, async (design) => {
        await withRollback(async (tx) => {
          const uid = await createUser(tx, 'p3@example.test')
          await asUser(tx, uid)
          await tx`update public.user_pin_designs set design_data = ${JSON.stringify(design)}::text::jsonb where user_id = ${uid}`
          const [row] = await tx`select design_data from public.user_pin_designs where user_id = ${uid}`
          expect(row.design_data).toEqual(design)
        })
      }),
      { numRuns: RUNS },
    )
  })

  // Feature: accounts-and-pins, Property 5: Username validation and case-insensitive uniqueness
  // Validates: Requirements 3.2, 3.3, 4.5
  it('Property 5: usernames are accepted exactly when valid and not taken ignoring case', async () => {
    const nameArb = fc.oneof(
      fc.stringMatching(/^[A-Za-z0-9_]{3,20}$/),
      fc.string({ minLength: 0, maxLength: 25 }),
      fc.stringMatching(/^[A-Za-z0-9_åäöÅÄÖ\- .]{1,24}$/),
    )
    await fc.assert(
      fc.asyncProperty(nameArb, fc.boolean(), fc.boolean(), async (name, takeFirst, viaChange) => {
        const valid = /^[A-Za-z0-9_]{3,20}$/.test(name)
        await withRollback(async (tx) => {
          const existing = 'Taken_Name'
          if (takeFirst) await createUser(tx, 'taken@example.test', true, existing)
          const candidate = takeFirst && valid ? existing.toLowerCase() : name
          const shouldPass = /^[A-Za-z0-9_]{3,20}$/.test(candidate) && !takeFirst
            ? true
            : /^[A-Za-z0-9_]{3,20}$/.test(candidate) && candidate.toLowerCase() !== existing.toLowerCase()
          const run = async () => {
            if (viaChange) {
              const uid = await createUser(tx, 'changer@example.test')
              await asUser(tx, uid)
              await tx`select public.change_username(${candidate})`
              await clearAuth(tx)
            } else {
              await createUser(tx, 'new@example.test', true, candidate)
            }
          }
          if (shouldPass) await run()
          else {
            const { code } = await expectError(run)
            expect(['FK011', 'FK013']).toContain(code)
          }
        })
      }),
      { numRuns: RUNS },
    )
  })

  // Feature: accounts-and-pins, Property 6: Username change limit
  // Validates: Requirements 4.4, 4.6
  it('Property 6: a change succeeds exactly when 30 days have passed or no change exists', async () => {
    await fc.assert(
      fc.asyncProperty(fc.option(fc.integer({ min: 0, max: 60 * 24 * 3600 }), { nil: null }), async (secondsAgo) => {
        await withRollback(async (tx) => {
          const uid = await createUser(tx, 'p6@example.test', true, 'Before_6')
          if (secondsAgo !== null) {
            await tx`update public.profiles set username_changed_at = now() - make_interval(secs => ${secondsAgo}) where user_id = ${uid}`
          }
          const allowed = secondsAgo === null || secondsAgo >= 30 * 24 * 3600
          await asUser(tx, uid)
          const change = tx`select public.change_username('After_6')`
          if (allowed) {
            await change
            await clearAuth(tx)
            const [row] = await tx`select username, username_changed_at > now() - interval '1 minute' as recent from public.profiles where user_id = ${uid}`
            expect(row).toEqual({ username: 'After_6', recent: true })
          } else {
            expect((await expectError(() => change)).code).toBe('FK012')
          }
        })
      }),
      { numRuns: RUNS },
    )
  })
})

describe('authentication flow (task 4.12)', () => {
  let api = ''
  let key = ''
  beforeAll(() => {
    const raw = execSync('npx supabase status -o json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    const status = JSON.parse(raw.slice(raw.indexOf('{')))
    api = status.API_URL
    key = status.ANON_KEY ?? status.PUBLISHABLE_KEY
    if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(api)) throw new Error('local stack only')
  })

  it('an unverified account gets no session and its email is never public', async () => {
    const headers = { apikey: key, 'Content-Type': 'application/json' }
    const stamp = Date.now() % 1e9
    const email = `flow-${stamp}@example.test`
    const username = `flow_${stamp}`
    const password = 'Flow-test-password-1'
    try {
      const signup = await fetch(`${api}/auth/v1/signup`, { method: 'POST', headers, body: JSON.stringify({ email, password, data: { username } }) })
      expect(signup.status).toBe(200)
      const body = (await signup.json()) as { access_token?: string; session?: unknown }
      expect(body.access_token ?? null).toBeNull()

      const login = await fetch(`${api}/auth/v1/token?grant_type=password`, { method: 'POST', headers, body: JSON.stringify({ email, password }) })
      expect(login.ok).toBe(false)

      const [profile] = await sql`select username from public.profiles p join auth.users u on u.id = p.user_id where u.email = ${email}`
      expect(profile?.username).toBe(username)

      // Not visitable before confirmation; after confirmation only username and design are returned.
      const rpc = (name: string) => fetch(`${api}/rest/v1/rpc/get_public_profile`, { method: 'POST', headers, body: JSON.stringify({ p_username: name }) })
      expect(await (await rpc(username)).json()).toEqual([])
      await sql`update auth.users set email_confirmed_at = now() where email = ${email}`
      const rows = (await (await rpc(username)).json()) as Record<string, unknown>[]
      expect(rows).toHaveLength(1)
      expect(Object.keys(rows[0]).sort()).toEqual(['design_data', 'user_id', 'username'])
      expect(JSON.stringify(rows)).not.toContain(email)

      // Signing in now works; a duplicate username is rejected at sign-up.
      expect((await fetch(`${api}/auth/v1/token?grant_type=password`, { method: 'POST', headers, body: JSON.stringify({ email, password }) })).ok).toBe(true)
      const dup = await fetch(`${api}/auth/v1/signup`, { method: 'POST', headers, body: JSON.stringify({ email: `dup-${email}`, password, data: { username: username.toUpperCase() } }) })
      expect(dup.ok).toBe(false)
    } finally {
      await sql`delete from auth.users where email in (${email}, ${'dup-' + email})`
    }
  })
})