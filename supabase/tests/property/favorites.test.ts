import fc from 'fast-check'
import postgres from 'postgres'
import { afterAll, describe, expect, it } from 'vitest'
import { validDesignArb } from '../../../src/pin-design/arbitraries.ts'
import { LOCAL_DB_URL, asUser, clearAuth, createUser, expectError, sql, withRollback, type Tx } from './harness.ts'
import { cleanupTestRows } from './testCleanup.ts'

afterAll(async () => {
  await sql.end()
})

const RUNS = 100
const STATUSES = ['pending', 'active', 'unreferenced', 'failed', 'blocked', 'deleted'] as const
const ALLOWED: Record<string, string[]> = {
  pending: ['active', 'failed', 'blocked'], active: ['unreferenced', 'blocked'],
  failed: ['deleted'], unreferenced: ['deleted'], blocked: ['deleted'], deleted: [],
}

async function pin(tx: Tx, uid: string, visibility: 'public' | 'private' = 'public') {
  await asUser(tx, uid)
  const [r] = await tx`select public.create_pin('Spot', 57.5, 15.5, 'yes', null, null, ${visibility}) as id`
  await clearAuth(tx)
  return r.id as string
}
const activeImage = async (tx: Tx, pinId: string, uploader: string) =>
  (await tx`select tests.add_active_image(${pinId}, ${uploader}) as id`)[0].id as string
const favorite = async (tx: Tx, uid: string, original: string) => {
  await asUser(tx, uid)
  const [r] = await tx`select public.favorite_pin(${original}) as id`
  await clearAuth(tx)
  return r.id as string
}
const realCountMatches = async (tx: Tx) => (await tx`
  select count(*)::int as n from public.pin_registry r
   where r.favorite_count <> (select count(*) from public.pins c where c.pin_type = 'favorite' and c.original_pin_id = r.pin_id)`)[0].n === 0

describe('step D database properties', () => {
  // Feature: accounts-and-pins, Property 7: Design propagation and snapshot stability
  // Validates: Requirements 8.5, 8.6
  it('Property 7: normal pins show the current design; copies keep the snapshot', async () => {
    await fc.assert(fc.asyncProperty(validDesignArb, async (design) => {
      await withRollback(async (tx) => {
        const cr = await createUser(tx, 'p7c@example.test')
        const fan = await createUser(tx, 'p7f@example.test')
        const orig = await pin(tx, cr)
        const copy = await favorite(tx, fan, orig)
        const [{ design_data: before }] = await tx`select design_data from public.user_pin_designs where user_id = ${cr}`
        await asUser(tx, cr)
        await tx`update public.user_pin_designs set design_data = ${JSON.stringify(design)}::text::jsonb where user_id = ${cr}`
        await asUser(tx, fan)
        const rows = await tx`select pin_id, design_data from public.get_pin_owner_info(${[orig, copy]}::uuid[])`
        const byId = Object.fromEntries(rows.map((r) => [r.pin_id, r.design_data]))
        expect(byId[orig]).toEqual(design)
        expect(byId[copy]).toEqual(before)
      })
    }), { numRuns: RUNS })
  })

  // Feature: accounts-and-pins, Property 12: Quotas are separate and count re-creations
  // Validates: Requirements 13.2, 13.3, 13.4, 13.6
  it('Property 12: private and copy quotas are independent, and re-creating a copy counts', async () => {
    await fc.assert(fc.asyncProperty(fc.integer({ min: 0, max: 31 }), fc.integer({ min: 0, max: 31 }), fc.integer({ min: 0, max: 12 }),
      async (privates, copies, publishes) => {
        await withRollback(async (tx) => {
          const uid = await createUser(tx, 'p12@example.test')
          const insert = (type: string, n: number) => n > 0
            ? tx`insert into public.pin_activity_log (user_id, event_type, created_at) select ${uid}, ${type}, now() - interval '1 hour' from generate_series(1, ${n})`
            : Promise.resolve()
          await insert('create_private', privates)
          await insert('create_favorite', copies)
          await insert('publish', publishes)
          await asUser(tx, uid)
          await tx`savepoint s`
          const priv = tx`select public.create_pin('P', 1, 1, 'yes', null, null, 'private')`
          if (privates < 30) await priv
          else { expect((await expectError(() => priv)).code).toBe('FK001'); await tx`rollback to savepoint s` }
          // The copy quota is checked by consume_quota exactly as favorite_pin calls it.
          await clearAuth(tx)
          await tx`savepoint s2`
          const fav = tx`select private.consume_quota(${uid}, 'create_favorite')`
          if (copies < 30) await fav
          else { expect((await expectError(() => fav)).code).toBe('FK001'); await tx`rollback to savepoint s2` }
        })
      }), { numRuns: RUNS })
    await withRollback(async (tx) => {
      const cr = await createUser(tx, 'p12c@example.test')
      const fan = await createUser(tx, 'p12f@example.test')
      const orig = await pin(tx, cr)
      for (let i = 0; i < 3; i++) {
        const copy = await favorite(tx, fan, orig)
        await asUser(tx, fan)
        await tx`select public.delete_own_pin(${copy})`
        await clearAuth(tx)
      }
      const [{ n }] = await tx`select count(*)::int as n from public.pin_activity_log where user_id = ${fan} and event_type = 'create_favorite'`
      expect(n).toBe(3)
    })
  })

  // Feature: accounts-and-pins, Property 13: Edits, deletions and self-favourite toggles consume no quota
  // Validates: Requirements 15.3 (toggle part)
  // Feature: accounts-and-pins, Property 17: Self-favourite toggle is an involution
  // Validates: Requirements 15.1, 15.2, 15.5, 15.7
  it('Properties 13 and 17: toggles flip is_favorite, create nothing and consume no quota', async () => {
    await fc.assert(fc.asyncProperty(fc.integer({ min: 0, max: 7 }), fc.constantFrom('public', 'private'), async (n, visibility) => {
      await withRollback(async (tx) => {
        const uid = await createUser(tx, 'p17@example.test')
        const other = await createUser(tx, 'p17o@example.test')
        const id = await pin(tx, uid, visibility as 'public' | 'private')
        const [{ before }] = await tx`select count(*)::int as before from public.pin_activity_log where user_id = ${uid}`
        await asUser(tx, uid)
        let last = false
        for (let i = 0; i < n; i++) last = (await tx`select public.toggle_own_favorite(${id}) as v`)[0].v
        expect(last).toBe(n % 2 === 1)
        await tx`update public.pins set name = 'Still editable' where pin_id = ${id}`
        await asUser(tx, other)
        await tx`savepoint s`
        expect((await expectError(() => tx`select public.toggle_own_favorite(${id})`)).code).toBe('FK002')
        await tx`rollback to savepoint s`
        await clearAuth(tx)
        const [row] = await tx`select is_favorite, (select count(*)::int from public.pins where owner_id = ${uid}) as pins,
          (select count(*)::int from public.pin_activity_log where user_id = ${uid}) as events,
          (select favorite_count from public.pin_registry where pin_id = ${id}) as fc
          from public.pins where pin_id = ${id}`
        expect(row).toEqual({ is_favorite: n % 2 === 1, pins: 1, events: before, fc: 0 })
      })
    }), { numRuns: RUNS })
  })

  // Feature: accounts-and-pins, Property 14: Favourite copy invariants
  // Validates: Requirements 14.1, 14.2, 14.6, 14.7, 14.13, 12.7
  it('Property 14: one private copy with the original fields, never public, readable only by its owner', async () => {
    const fields = fc.record({
      name: fc.stringMatching(/^[A-Za-zåäö ]{1,40}$/).filter((s) => s.trim().length > 0),
      lat: fc.double({ min: -89, max: 89, noNaN: true }), lng: fc.double({ min: -179, max: 179, noNaN: true }),
      permit: fc.constantFrom('yes', 'no', 'unknown'), info: fc.option(fc.string({ maxLength: 50 }), { nil: null }),
      desc: fc.option(fc.string({ maxLength: 80 }), { nil: null }),
      species: fc.uniqueArray(fc.integer({ min: 1, max: 27 }), { maxLength: 5 }),
    })
    await fc.assert(fc.asyncProperty(fields, async (f) => {
      await withRollback(async (tx) => {
        const cr = await createUser(tx, 'p14c@example.test')
        const fan = await createUser(tx, 'p14f@example.test')
        const stranger = await createUser(tx, 'p14s@example.test')
        const ids = (await tx`select species_id from public.species order by species_id`).map((r) => r.species_id as number)
        const species = f.species.map((i) => ids[i - 1])
        await asUser(tx, cr)
        const [{ id: orig }] = await tx`select public.create_pin(${f.name}, ${f.lat}, ${f.lng}, ${f.permit}, ${f.info}, ${f.desc}, 'public', ${species}::int[]) as id`
        const copy = await favorite(tx, fan, orig)
        const [o] = await tx`select name, latitude, longitude, permit_required, permit_info, description from public.pins where pin_id = ${orig}`
        const [c] = await tx`select name, latitude, longitude, permit_required, permit_info, description, visibility, pin_type from public.pins where pin_id = ${copy}`
        expect(c).toEqual({ ...o, visibility: 'private', pin_type: 'favorite' })
        const sp = await tx`select species_id from public.pin_species where pin_id = ${copy} order by sort_order`
        expect(sp.map((r) => r.species_id)).toEqual(species)
        await asUser(tx, fan)
        await tx`savepoint s`
        expect((await expectError(() => tx`select public.favorite_pin(${orig})`)).code).toBe('23505')
        await tx`rollback to savepoint s`
        expect((await expectError(() => tx`select public.set_pin_visibility(${copy}, 'public')`)).code).toBe('FK002')
        await tx`rollback to savepoint s`
        await asUser(tx, stranger)
        expect(await tx`select 1 from public.pins where pin_id = ${copy}`).toHaveLength(0)
      })
    }), { numRuns: RUNS })
  })

  // Feature: accounts-and-pins, Property 15: Only active images are copied
  // Validates: Requirements 14.3
  it('Property 15: the copy references exactly the active slots of active images, in order', async () => {
    const slot = fc.constantFrom('active', 'pending', 'unreferenced-free')
    await fc.assert(fc.asyncProperty(fc.array(slot, { minLength: 0, maxLength: 7 }), async (slots) => {
      await withRollback(async (tx) => {
        const cr = await createUser(tx, 'p15c@example.test')
        const fan = await createUser(tx, 'p15f@example.test')
        const orig = await pin(tx, cr)
        const expected: string[] = []
        for (const [i, kind] of slots.entries()) {
          if (kind === 'active') expected.push((await tx`select tests.add_active_image(${orig}, ${cr}, ${i}) as id`)[0].id)
          else if (kind === 'pending') await tx`select tests.add_pending_image(${orig}, ${cr}, ${i})`
          else {
            // An image whose slot was removed elsewhere is not referenced by the original.
            const id = (await tx`select tests.add_active_image(${orig}, ${cr}, ${i}) as id`)[0].id
            await tx`delete from public.pin_images where image_id = ${id}`
          }
        }
        const copy = await favorite(tx, fan, orig)
        const rows = await tx`select image_id, sort_order, slot_state from public.pin_images where pin_id = ${copy} order by sort_order`
        expect(rows.map((r) => r.image_id)).toEqual(expected)
        expect(rows.every((r) => r.slot_state === 'active')).toBe(true)
        const origOrder = await tx`select image_id, sort_order from public.pin_images where pin_id = ${orig} and image_id = any(${expected}::uuid[]) order by sort_order`
        expect(rows.map((r) => r.sort_order)).toEqual(origOrder.map((r) => r.sort_order))
      })
    }), { numRuns: RUNS })
  })

  // Feature: accounts-and-pins, Property 16: favorite_count equals the real count
  // Validates: Requirements 14.11, 15.6, 26.1
  it('Property 16: favorite_count always equals the number of existing copies', async () => {
    const op = fc.oneof(
      fc.record({ op: fc.constant('fav'), user: fc.integer({ min: 0, max: 3 }), pin: fc.integer({ min: 0, max: 1 }) }),
      fc.record({ op: fc.constant('unfav'), user: fc.integer({ min: 0, max: 3 }), pin: fc.integer({ min: 0, max: 1 }) }),
      fc.record({ op: fc.constant('toggle'), user: fc.constant(0), pin: fc.integer({ min: 0, max: 1 }) }),
      fc.record({ op: fc.constant('deleteOriginal'), user: fc.constant(0), pin: fc.integer({ min: 0, max: 1 }) }),
    )
    await fc.assert(fc.asyncProperty(fc.array(op, { maxLength: 15 }), async (ops) => {
      await withRollback(async (tx) => {
        const users = [] as string[]
        for (let i = 0; i < 4; i++) users.push(await createUser(tx, `p16-${i}@example.test`))
        const originals = [await pin(tx, users[0]), await pin(tx, users[0])]
        const copies = new Map<string, string>()
        for (const o of ops) {
          const key = `${o.user}:${o.pin}`
          const original = originals[o.pin]
          const exists = (await tx`select 1 from public.pins where pin_id = ${original}`).length > 0
          await asUser(tx, users[o.user])
          await tx`savepoint s`
          try {
            if (o.op === 'fav' && o.user > 0 && exists && !copies.has(key)) copies.set(key, (await tx`select public.favorite_pin(${original}) as id`)[0].id)
            if (o.op === 'unfav' && copies.has(key)) { await tx`select public.delete_own_pin(${copies.get(key)!})`; copies.delete(key) }
            if (o.op === 'toggle' && exists) await tx`select public.toggle_own_favorite(${original})`
            if (o.op === 'deleteOriginal' && exists) await tx`select public.delete_own_pin(${original})`
          } catch { await tx`rollback to savepoint s` }
          await clearAuth(tx)
          expect(await realCountMatches(tx)).toBe(true)
        }
      })
    }), { numRuns: RUNS })
  })

  // Feature: accounts-and-pins, Property 20: Image lifecycle moves only forward
  // Validates: Requirements 19.1, 19.2
  it('Property 20: a status update succeeds exactly for the allowed transitions; rows are never deleted', async () => {
    await fc.assert(fc.asyncProperty(fc.constantFrom(...STATUSES), fc.constantFrom(...STATUSES), async (from, to) => {
      await withRollback(async (tx) => {
        const uid = await createUser(tx, 'p20@example.test')
        const p = await pin(tx, uid)
        const [{ id }] = await tx`insert into public.images (uploader_id, uploaded_to_pin_id, status, storage_path, blocked_reason, blocked_at, upload_window_ends_at)
          values (${uid}, ${p}, 'pending', 'x/' || gen_random_uuid() || '.webp', null, null, now()) returning image_id as id`
        // Walk to `from` along allowed edges.
        const path: Record<string, string[]> = { pending: [], active: ['active'], unreferenced: ['active', 'unreferenced'],
          failed: ['failed'], blocked: ['blocked'], deleted: ['failed', 'deleted'] }
        for (const s of path[from]) await tx`update public.images set status = ${s}, blocked_reason = ${s === 'blocked' ? 'admin' : null}, blocked_at = ${s === 'blocked' ? new Date() : null} where image_id = ${id}`
        await tx`savepoint s`
        const attempt = tx`update public.images set status = ${to}, blocked_reason = coalesce(blocked_reason, ${to === 'blocked' ? 'admin' : null}), blocked_at = coalesce(blocked_at, ${to === 'blocked' ? new Date() : null}) where image_id = ${id}`
        if (from === to || ALLOWED[from].includes(to)) await attempt
        else { expect((await expectError(() => attempt)).code).toBe('23514'); await tx`rollback to savepoint s` }
        await tx`savepoint d`
        expect((await expectError(() => tx`delete from public.images where image_id = ${id}`)).code).toBe('42501')
      })
    }), { numRuns: RUNS })
  })

  // Feature: accounts-and-pins, Property 22: Reference removal keeps shared files
  // Validates: Requirements 18.5, 18.6, 19.3, 19.4
  it('Property 22: an image stays active until its last reference is removed', async () => {
    await fc.assert(fc.asyncProperty(fc.integer({ min: 1, max: 4 }), fc.boolean(), async (fans, pending) => {
      await withRollback(async (tx) => {
        const cr = await createUser(tx, 'p22c@example.test')
        const orig = await pin(tx, cr)
        const img = pending
          ? (await tx`select tests.add_pending_image(${orig}, ${cr}) as id`)[0].id
          : await activeImage(tx, orig, cr)
        const holders: [string, string][] = [[cr, orig]]
        if (!pending) for (let i = 0; i < fans; i++) {
          const fan = await createUser(tx, `p22f${i}@example.test`)
          holders.push([fan, await favorite(tx, fan, orig)])
        }
        // D-41 (task 30.1): deleting the ORIGINAL retires its images everywhere, so the copies are
        // deleted first (reference removal keeps the image active) and the original goes last.
        const ordered = [...holders.slice(1), holders[0]]
        for (const [i, [owner, pinId]] of ordered.entries()) {
          await asUser(tx, owner)
          await tx`select public.delete_own_pin(${pinId})`
          await clearAuth(tx)
          const [{ status }] = await tx`select status from public.images where image_id = ${img}`
          const last = i === ordered.length - 1
          expect(status).toBe(last ? 'blocked' : 'active')
        }
      })
    }), { numRuns: RUNS })
  })
})

describe('step D concurrency (task 11.7)', () => {
  const run = async (f: (c: postgres.Sql) => Promise<unknown>) => {
    const c = postgres(LOCAL_DB_URL, { max: 1, onnotice: () => {} })
    try { return await f(c) } finally { await c.end() }
  }
  const setup = async () => {
    const stamp = `${Date.now()}-${Math.random()}`
    const [{ id: cr }] = await sql`select tests.create_user(${'cc-' + stamp + '@example.test'}) as id`
    const [{ id: fan }] = await sql`select tests.create_user(${'cf-' + stamp + '@example.test'}) as id`
    const orig = await sql.begin(async (tx) => {
      await tx`select tests.authenticate_as(${cr}::uuid)`
      return (await tx`select public.create_pin('Race', 57, 15, 'yes', null, null, 'public') as id`)[0].id as string
    })
    const [{ id: img }] = await sql`select tests.add_active_image(${orig}, ${cr}) as id`
    return { cr, fan, orig, img }
  }
  const cleanup = async (users: string[]) => {
    // Images, queue rows and registry rows first (they can no longer be attributed once the users are gone).
    await cleanupTestRows(users)
    await sql`delete from auth.users where id = any(${users}::uuid[])`
  }

  // Feature: accounts-and-pins, Property 21: Total removal leaves no references (parallel part)
  // Validates: Requirements 19.11, 19.12, 29.4
  it('blocking an image while favouriting never leaves a reference to the blocked image', async () => {
    for (let round = 0; round < 15; round++) {
      const { cr, fan, orig, img } = await setup()
      try {
        await Promise.allSettled([
          run((c) => c.begin(async (tx) => { await tx`select private.retire_image(${img}, 'total', 'uploader')` })),
          run((c) => c.begin(async (tx) => { await tx`select tests.authenticate_as(${fan}::uuid)`; await tx`select public.favorite_pin(${orig})` })),
        ])
        const [{ status }] = await sql`select status from public.images where image_id = ${img}`
        expect(status).toBe('blocked')
        expect(await sql`select 1 from public.pin_images where image_id = ${img}`).toHaveLength(0)
      } finally { await cleanup([cr, fan]) }
    }
  }, 120_000)

  it('favouriting and deleting the same original serialise (Requirement 29.6)', async () => {
    for (let round = 0; round < 15; round++) {
      const { cr, fan, orig } = await setup()
      try {
        await Promise.allSettled([
          run((c) => c.begin(async (tx) => { await tx`select tests.authenticate_as(${cr}::uuid)`; await tx`select public.delete_own_pin(${orig})` })),
          run((c) => c.begin(async (tx) => { await tx`select tests.authenticate_as(${fan}::uuid)`; await tx`select public.favorite_pin(${orig})` })),
        ])
        expect(await sql`select 1 from public.pins where pin_id = ${orig}`).toHaveLength(0)
        const copies = await sql`select pin_id from public.pins where original_pin_id = ${orig}`
        const [{ favorite_count }] = await sql`select favorite_count from public.pin_registry where pin_id = ${orig}`
        expect(favorite_count).toBe(copies.length)
      } finally { await cleanup([cr, fan]) }
    }
  }, 120_000)
})