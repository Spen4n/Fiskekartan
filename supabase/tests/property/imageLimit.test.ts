import fc from 'fast-check'
import postgres from 'postgres'
import { afterAll, describe, expect, it } from 'vitest'
import { LOCAL_DB_URL, asUser, clearAuth, createUser, expectError, sql, withRollback, type Tx } from './harness.ts'

// Committed users created by the concurrency scripts; removed in afterAll even when a test fails.
const committedUsers = new Set<string>()

async function removeCommitted(users: string[]) {
  if (users.length === 0) return
  const ids = users as string[]
  await sql`delete from public.pin_images where pin_id in (select pin_id from public.pins where owner_id = any(${ids}::uuid[]))`
  await sql`delete from public.pins where owner_id = any(${ids}::uuid[])`
  await sql`delete from public.storage_deletion_queue where image_id in (select image_id from public.images where uploader_id = any(${ids}::uuid[]))`
  await sql`delete from auth.users where id = any(${ids}::uuid[])`
  for (const id of ids) committedUsers.delete(id)
}

afterAll(async () => {
  try {
    await removeCommitted([...committedUsers])
  } finally {
    await sql.end()
  }
})

const MAX_SLOTS = 7

// ---------------------------------------------------------------------------
// Property 19 (single transaction, random operation sequences)
// ---------------------------------------------------------------------------

type Op =
  | { kind: 'upload'; pin: number }
  | { kind: 'activate'; pin: number; n: number }
  | { kind: 'fail'; pin: number; n: number }
  | { kind: 'remove'; pin: number; n: number }
  | { kind: 'deleteEverywhere'; pin: number; n: number }
  | { kind: 'favorite' }

const pinIdx = fc.integer({ min: 0, max: 1 })
const slotIdx = fc.integer({ min: 0, max: 6 })
const opArb: fc.Arbitrary<Op> = fc.oneof(
  { weight: 5, arbitrary: fc.record({ kind: fc.constant('upload' as const), pin: pinIdx }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant('activate' as const), pin: pinIdx, n: slotIdx }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('fail' as const), pin: pinIdx, n: slotIdx }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant('remove' as const), pin: pinIdx, n: slotIdx }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('deleteEverywhere' as const), pin: pinIdx, n: slotIdx }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('favorite' as const) }) },
)

async function slots(tx: Tx, pinId: string) {
  return tx`select image_id, sort_order, slot_state from public.pin_images where pin_id = ${pinId} order by sort_order`
}

async function checkInvariant(tx: Tx, pinIds: string[]) {
  for (const id of pinIds) {
    const rows = await slots(tx, id)
    expect(rows.length).toBeLessThanOrEqual(MAX_SLOTS)
    const orders = rows.map((r) => r.sort_order as number)
    expect(new Set(orders).size).toBe(orders.length)
    for (const o of orders) {
      expect(o).toBeGreaterThanOrEqual(0)
      expect(o).toBeLessThanOrEqual(6)
    }
  }
}

describe('step E image limit (task 18.9)', () => {
  // Feature: accounts-and-pins, Property 19: A pin never holds more than seven images
  // Validates: Requirements 17.3, 18.1, 18.2
  it('Property 19: at most 7 unique slots in 0..6; request_upload fails exactly when 7 are taken', async () => {
    await fc.assert(fc.asyncProperty(fc.array(opArb, { minLength: 1, maxLength: 30 }), async (ops) => {
      await withRollback(async (tx) => {
        const owner = await createUser(tx, 'p19o@example.test')
        const fan = await createUser(tx, 'p19f@example.test')
        await asUser(tx, owner)
        const [{ id: original }] = await tx`select public.create_pin('Limit', 57.5, 15.5, 'yes', null, null, 'public') as id`
        await clearAuth(tx)
        const pins: { id: string; owner: string }[] = [{ id: original, owner }]

        for (const op of ops) {
          if (op.kind === 'favorite') {
            if (pins.length === 1) {
              await asUser(tx, fan)
              const [{ id }] = await tx`select public.favorite_pin(${original}) as id`
              await clearAuth(tx)
              pins.push({ id, owner: fan })
            }
          } else {
            const target = pins[op.pin % pins.length]
            const rows = await slots(tx, target.id)
            if (op.kind === 'upload') {
              await asUser(tx, target.owner)
              if (rows.length >= MAX_SLOTS) {
                await tx`savepoint s`
                const err = await expectError(() => tx`select * from public.request_upload(${target.id}, 'image/jpeg', 100)`)
                expect(err.code).toBe('FK005')
                await tx`rollback to savepoint s`
              } else {
                const used = new Set(rows.map((r) => r.sort_order as number))
                const lowest = [0, 1, 2, 3, 4, 5, 6].find((i) => !used.has(i))
                const [r] = await tx`select * from public.request_upload(${target.id}, 'image/jpeg', 100)`
                expect(r.sort_order).toBe(lowest)
              }
              await clearAuth(tx)
            } else if (rows.length > 0) {
              const row = rows[op.n % rows.length]
              const imageId = row.image_id as string
              if (op.kind === 'activate' || op.kind === 'fail') {
                if (row.slot_state === 'reserved') {
                  const [{ c }] = await tx`select public.claim_image_processing(${imageId}) as c`
                  expect(c.result).toBe('claimed')
                  if (op.kind === 'activate') {
                    const [{ a }] = await tx`select public.activate_image(${imageId}, ${c.token}::uuid, ${imageId + '/' + c.token + '.webp'}) as a`
                    expect(a.result).toBe('activated')
                  } else {
                    const [{ f }] = await tx`select public.fail_image(${imageId}, ${c.token}::uuid) as f`
                    expect(f.result).toBe('failed')
                  }
                }
              } else if (op.kind === 'remove') {
                await asUser(tx, target.owner)
                await tx`select public.remove_image_from_pin(${target.id}, ${imageId})`
                await clearAuth(tx)
              } else {
                const [{ uploader_id }] = await tx`select uploader_id from public.images where image_id = ${imageId}`
                await asUser(tx, uploader_id)
                await tx`select public.delete_image_everywhere(${imageId})`
                await clearAuth(tx)
              }
            }
          }
          await checkInvariant(tx, pins.map((p) => p.id))
        }
      })
    }), { numRuns: 40 })
  }, 300_000)
})

// ---------------------------------------------------------------------------
// Concurrency scripts (real, separate, committed connections)
// ---------------------------------------------------------------------------

describe('step E image limit concurrency (task 18.9)', () => {
  const ROUNDS = 5

  async function setup(withCopyOf5: boolean) {
    const stamp = `${Date.now()}-${Math.random()}`
    const [{ id: owner }] = await sql`select tests.create_user(${'il-o-' + stamp + '@example.test'}) as id`
    const [{ id: fan }] = await sql`select tests.create_user(${'il-f-' + stamp + '@example.test'}) as id`
    committedUsers.add(owner)
    committedUsers.add(fan)
    const original = await sql.begin(async (tx) => {
      await tx`select tests.authenticate_as(${owner}::uuid)`
      return (await tx`select public.create_pin('Race', 57, 15, 'yes', null, null, 'public') as id`)[0].id as string
    })
    let target = original
    let uploader = owner as string
    if (withCopyOf5) {
      for (let i = 0; i < 5; i++) await sql`select tests.add_active_image(${original}, ${owner}) as id`
      target = await sql.begin(async (tx) => {
        await tx`select tests.authenticate_as(${fan}::uuid)`
        return (await tx`select public.favorite_pin(${original}) as id`)[0].id as string
      })
      uploader = fan
    }
    return { users: [owner, fan] as string[], target, uploader: uploader as string }
  }

  /**
   * Opens `n` separate connections, each starts a transaction as `uid` and waits on an
   * advisory lock held by a coordinator transaction. Once all `n` wait, the coordinator
   * commits, which releases every worker at the same moment.
   */
  async function parallel<T>(n: number, uid: string, work: (tx: postgres.TransactionSql) => Promise<T>) {
    const key = Math.floor(Math.random() * 2_000_000_000) + 1
    const clients = Array.from({ length: n }, () => postgres(LOCAL_DB_URL, { max: 1, onnotice: () => {} }))
    let workers: Promise<PromiseSettledResult<T>[]> = Promise.resolve([])
    try {
      await sql.begin(async (coordinator) => {
        await coordinator`select pg_advisory_xact_lock(${key})`
        workers = Promise.allSettled(clients.map((c) => c.begin(async (tx) => {
          await tx`select pg_advisory_xact_lock_shared(${key})`
          await tx`select tests.authenticate_as(${uid}::uuid)`
          return work(tx)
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

  const upload = (pinId: string) => (tx: postgres.TransactionSql) =>
    tx`select * from public.request_upload(${pinId}, 'image/jpeg', 100)`

  // Feature: accounts-and-pins, Property 19 (parallel part)
  // Validates: Requirements 17.3, 18.1, 18.2, 29.2
  it('8 parallel uploads on an empty pin reserve exactly 7 slots; one gets image_limit_reached', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const { users, target, uploader } = await setup(false)
      try {
        const results = await parallel(8, uploader, upload(target))
        const ok = results.filter((r) => r.status === 'fulfilled')
        const bad = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected')
        expect(ok).toHaveLength(7)
        expect(bad).toHaveLength(1)
        expect((bad[0].reason as { code?: string }).code).toBe('FK005')
        const rows = await sql`select sort_order, slot_state from public.pin_images where pin_id = ${target} order by sort_order`
        expect(rows.map((r) => r.sort_order)).toEqual([0, 1, 2, 3, 4, 5, 6])
        expect(rows.every((r) => r.slot_state === 'reserved')).toBe(true)
      } finally { await removeCommitted(users) }
    }
  }, 120_000)

  // Validates: Requirements 18.1, 18.2, 29.3
  it('a favourite copy with 5 inherited images and 3 parallel uploads accepts exactly 2', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const { users, target, uploader } = await setup(true)
      try {
        const before = await sql`select sort_order from public.pin_images where pin_id = ${target} order by sort_order`
        expect(before).toHaveLength(5)
        const results = await parallel(3, uploader, upload(target))
        const ok = results.filter((r) => r.status === 'fulfilled')
        const bad = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected')
        expect(ok).toHaveLength(2)
        expect(bad).toHaveLength(1)
        expect((bad[0].reason as { code?: string }).code).toBe('FK005')
        const rows = await sql`select sort_order from public.pin_images where pin_id = ${target} order by sort_order`
        const orders = rows.map((r) => r.sort_order as number)
        expect(orders).toHaveLength(7)
        expect(new Set(orders).size).toBe(7)
        expect(Math.min(...orders)).toBe(0)
        expect(Math.max(...orders)).toBe(6)
      } finally { await removeCommitted(users) }
    }
  }, 120_000)
})
