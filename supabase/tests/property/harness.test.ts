import fc from 'fast-check'
import { afterAll, describe, expect, it } from 'vitest'
import { asAnon, asUser, createUser, expectError, setClaims, sql, withRollback } from './harness.ts'

afterAll(async () => {
  await sql.end()
})

const countUsers = async (prefix: string) => {
  const [row] = await sql`select count(*)::int as n from auth.users where email like ${prefix + '%'}`
  return row.n as number
}

describe('database test harness', () => {
  it('rolls back every iteration so no data leaks between runs', async () => {
    const prefix = `harness-${Date.now()}-`
    await fc.assert(
      fc.asyncProperty(fc.uniqueArray(fc.stringMatching(/^[a-z0-9]{1,12}$/), { minLength: 1, maxLength: 5 }), async (names) => {
        const inside = await withRollback(async (tx) => {
          for (const name of names) await createUser(tx, `${prefix}${name}@example.test`)
          const [row] = await tx`select count(*)::int as n from auth.users where email like ${prefix + '%'}`
          return row.n as number
        })
        expect(inside).toBe(names.length)
        expect(await countUsers(prefix)).toBe(0)
      }),
      { numRuns: 100 },
    )
  })

  it('simulates roles and JWT claims', async () => {
    await withRollback(async (tx) => {
      const uid = await createUser(tx, 'claims@example.test')
      await setClaims(tx, uid)
      const [row] = await tx`select private.assert_user() as id`
      expect(row.id).toBe(uid)

      await asUser(tx, uid)
      const [who] = await tx`select current_user as role, auth.uid() as uid`
      expect(who).toEqual({ role: 'authenticated', uid })
    })
    await withRollback(async (tx) => {
      await asAnon(tx)
      const error = await expectError(() => tx`select private.assert_user()`)
      expect(error.code).toBe('42501')
    })
  })
})