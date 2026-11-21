import fc from 'fast-check'
import { afterAll, describe, expect, it } from 'vitest'
import postgres from 'postgres'
import { LOCAL_DB_URL, asAnon, asUser, clearAuth, createUser, expectError, sql, withRollback, type Tx } from './harness.ts'

afterAll(async () => {
  await sql.end()
})

const RUNS = 100

async function createPin(tx: Tx, visibility: 'public' | 'private', lat = 57.5, lng = 15.5) {
  const [row] = await tx`select public.create_pin('Spot', ${lat}, ${lng}, 'unknown', null, null, ${visibility}) as id`
  return row.id as string
}

// A small square zone around (lat, lng), half-size d degrees.
async function addZone(tx: Tx, lat: number, lng: number, d: number) {
  await clearAuth(tx)
  const wkt = `MULTIPOLYGON(((${lng - d} ${lat - d}, ${lng + d} ${lat - d}, ${lng + d} ${lat + d}, ${lng - d} ${lat + d}, ${lng - d} ${lat - d})))`
  await tx`insert into public.restricted_zones (name, area, source_url) values ('Test zone', extensions.st_geogfromtext(${wkt}), 'https://example.test/source')`
}

describe('step C database properties', () => {
  // Feature: accounts-and-pins, Property 8: Restricted-area rule on every write path
  // Validates: Requirements 10.1, 10.2, 10.3, 10.5, 25.8
  it('Property 8: public writes inside a valid zone fail on every path; private pins are allowed', async () => {
    const offset = fc.double({ min: -0.4, max: 0.4, noNaN: true })
    await fc.assert(
      fc.asyncProperty(offset, offset, fc.constantFrom('insert', 'publish', 'move'), async (dLat, dLng, path) => {
        await withRollback(async (tx) => {
          const uid = await createUser(tx, 'p8@example.test')
          await addZone(tx, 60, 15, 0.25)
          const inside = Math.abs(dLat) < 0.25 && Math.abs(dLng) < 0.25
          const lat = 60 + dLat
          const lng = 15 + dLng
          await asUser(tx, uid)
          // A private pin inside the zone is always fine.
          const priv = await createPin(tx, 'private', lat, lng)
          const attempt =
            path === 'insert' ? () => createPin(tx, 'public', lat, lng)
            : path === 'publish' ? () => tx`select public.set_pin_visibility(${priv}, 'public')`
            : async () => {
                const pub = await createPin(tx, 'public', 61, 15) // outside the zone
                await tx`update public.pins set latitude = ${lat}, longitude = ${lng} where pin_id = ${pub}`
              }
          await tx`savepoint s`
          if (inside) {
            expect((await expectError(attempt)).code).toBe('FK003')
            await tx`rollback to savepoint s`
          } else {
            await attempt()
          }
        })
      }),
      { numRuns: RUNS },
    )
  })

  it('Property 8: adding a zone leaves existing public pins unchanged', async () => {
    await withRollback(async (tx) => {
      const uid = await createUser(tx, 'p8b@example.test')
      await asUser(tx, uid)
      const pub = await createPin(tx, 'public', 60, 15)
      await addZone(tx, 60, 15, 0.25)
      const [row] = await tx`select visibility from public.pins where pin_id = ${pub}`
      expect(row.visibility).toBe('public')
      await asUser(tx, uid)
      await tx`update public.pins set name = 'Renamed' where pin_id = ${pub}` // editing without moving is allowed
    })
  })

  // Feature: accounts-and-pins, Property 9: Private notes are never exposed
  // Validates: Requirements 11.2, 11.4, 11.5
  it('Property 9: only the owner reads a note, on any visibility; deleting the pin deletes it', async () => {
    await fc.assert(
      fc.asyncProperty(fc.string({ maxLength: 5000 }), fc.constantFrom('public', 'private'), async (note, visibility) => {
        await withRollback(async (tx) => {
          const owner = await createUser(tx, 'p9o@example.test')
          const other = await createUser(tx, 'p9x@example.test')
          await asUser(tx, owner)
          const [{ id }] = await tx`select public.create_pin('Spot', 58, 16, 'no', null, null, ${visibility}, '{}', ${note}) as id`
          const [own] = await tx`select note from public.pin_private_notes where pin_id = ${id}`
          expect(own.note).toBe(note)
          await asUser(tx, other)
          expect(await tx`select note from public.pin_private_notes where pin_id = ${id}`).toHaveLength(0)
          await asAnon(tx)
          await tx`savepoint s`
          expect((await expectError(() => tx`select note from public.pin_private_notes`)).code).toBe('42501')
          await tx`rollback to savepoint s`
          await asUser(tx, owner)
          await tx`select public.delete_own_pin(${id})`
          await clearAuth(tx)
          expect(await tx`select 1 from public.pin_private_notes where pin_id = ${id}`).toHaveLength(0)
        })
      }),
      { numRuns: RUNS },
    )
  })

  // Feature: accounts-and-pins, Property 10: Species substring search (owner decision, task 26.5)
  // Case-insensitive, diacritic-sensitive: å, ä and ö are distinct letters.
  // Validates: Requirements 12.2, 12.3, 12.4
  it('Property 10: search returns exactly approved species with a name or alias containing the case-folded query', async () => {
    // Digits only, so a letter query can never match the suffix by chance.
    const sfx = String(Date.now())
    const species = [
      { slug: `abborre-t${sfx}`, sv: 'Abborre', en: 'European perch', status: 'approved' },
      { slug: `gadda-t${sfx}`, sv: 'Gädda', en: 'Northern pike', status: 'approved' },
      { slug: `oring-t${sfx}`, sv: 'Öring', en: 'Brown trout', status: 'approved' },
      { slug: `asp-t${sfx}`, sv: 'Asp', en: 'Asp', status: 'draft' },
    ]
    const norm = (s: string) => s.normalize('NFC').toLowerCase()
    const prefixArb = fc.oneof(
      fc.constantFrom(...species.flatMap((s) => [s.sv, s.en])).chain((name) =>
        fc.integer({ min: 1, max: name.length }).map((n) => name.slice(0, n))),
      fc.stringMatching(/^[a-zåäöA-ZÅÄÖ ]{1,6}$/),
    ).chain((p) => fc.boolean().map((upper) => (upper ? p.toUpperCase() : p)))
    await fc.assert(
      fc.asyncProperty(prefixArb, async (prefix) => {
        await withRollback(async (tx) => {
          // Take the seeded register out of the result set inside the rolled-back transaction
          // (draft species are never returned) without deleting rows that pins may reference,
          // then add a known set with unique slugs.
          await tx`update public.species set status = 'draft'`
          for (const s of species) {
            const [{ species_id }] = await tx`insert into public.species (slug, scientific_name, name_sv, name_en, status)
              values (${s.slug}, ${'Sci ' + s.slug}, ${s.sv}, ${s.en}, ${s.status}) returning species_id`
            await tx`insert into public.species_aliases (species_id, lang, alias) values (${species_id}, 'sv', ${s.sv}), (${species_id}, 'en', ${s.en})`
          }
          await asAnon(tx)
          const rows = await tx`select slug from public.search_species(${prefix})`
          const q = norm(prefix.trim())
          const expected = q === '' ? [] : species
            .filter((s) => s.status === 'approved' && [s.sv, s.en, 'Sci ' + s.slug].some((a) => norm(a).includes(q)))
            .map((s) => s.slug)
          expect(rows.map((r) => r.slug).sort()).toEqual(expected.sort())
        })
      }),
      { numRuns: RUNS },
    )
  })

  // Feature: accounts-and-pins, Property 11: Publish quota over rolling windows
  // Validates: Requirements 13.1, 13.5, 13.9
  it('Property 11: a publish succeeds exactly when fewer than 10 in 24 h and 40 in 7 days exist', async () => {
    const hoursAgo = fc.array(fc.double({ min: 0.01, max: 24 * 8, noNaN: true }), { maxLength: 45 })
    await fc.assert(
      fc.asyncProperty(hoursAgo, fc.array(fc.double({ min: 0.01, max: 23, noNaN: true }), { maxLength: 35 }), async (publishes, privates) => {
        await withRollback(async (tx) => {
          const uid = await createUser(tx, 'p11@example.test')
          for (const h of publishes) await tx`insert into public.pin_activity_log (user_id, event_type, created_at) values (${uid}, 'publish', now() - make_interval(secs => ${h * 3600}))`
          // Private-pin events never count towards the publish quota.
          for (const h of privates) await tx`insert into public.pin_activity_log (user_id, event_type, created_at) values (${uid}, 'create_private', now() - make_interval(secs => ${h * 3600}))`
          const day = publishes.filter((h) => h < 24).length
          const week = publishes.filter((h) => h < 24 * 7).length
          await asUser(tx, uid)
          if (day < 10 && week < 40) {
            await createPin(tx, 'public')
          } else {
            expect((await expectError(() => createPin(tx, 'public'))).code).toBe('FK001')
          }
        })
      }),
      { numRuns: RUNS },
    )
  })

  // Feature: accounts-and-pins, Property 13: Edits, deletions and self-favourite toggles consume no quota
  // Validates: Requirements 13.7, 13.8 (self-favourite part in task 11.6)
  it('Property 13: edits and deletions consume no quota and deleting restores none', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(fc.constantFrom('edit', 'move', 'delete', 'unpublish'), { maxLength: 8 }), async (ops) => {
        await withRollback(async (tx) => {
          const uid = await createUser(tx, 'p13@example.test')
          await asUser(tx, uid)
          const pins = [await createPin(tx, 'public'), await createPin(tx, 'private')]
          const count = async () => {
            const [r] = await tx`select count(*)::int as n from public.pin_activity_log where user_id = ${uid}`
            return r.n as number
          }
          await clearAuth(tx)
          const before = await count()
          await asUser(tx, uid)
          for (const [i, op] of ops.entries()) {
            const pin = pins[i % pins.length]
            const exists = (await tx`select 1 from public.pins where pin_id = ${pin}`).length > 0
            if (!exists) continue
            if (op === 'edit') await tx`update public.pins set name = ${'Edit ' + i}, description = 'd' where pin_id = ${pin}`
            if (op === 'move') await tx`update public.pins set latitude = 57.6 where pin_id = ${pin}`
            if (op === 'unpublish') await tx`select public.set_pin_visibility(${pin}, 'private')`
            if (op === 'delete') await tx`select public.delete_own_pin(${pin})`
          }
          await clearAuth(tx)
          expect(await count()).toBe(before)
        })
      }),
      { numRuns: RUNS },
    )
  })

  // Feature: accounts-and-pins, Property 18: Protected writes are rejected
  // Validates: Requirements 2.14, 2.15, 2.16
  it('Property 18: direct changes of protected columns fail and leave data unchanged', async () => {
    const column = fc.constantFrom(
      ['owner_id', 'gen_random_uuid()'], ['pin_type', `'favorite'`], ['original_pin_id', 'gen_random_uuid()'],
      ['visibility', `'private'`], ['visibility', `'public'`], ['pin_design_snapshot', `'{}'::jsonb`], ['is_favorite', 'true'],
      ['pin_id', 'gen_random_uuid()'], ['created_at', 'now()'],
    )
    await fc.assert(
      fc.asyncProperty(column, fc.constantFrom('public', 'private'), async ([col, value], visibility) => {
        await withRollback(async (tx) => {
          const uid = await createUser(tx, 'p18@example.test')
          await asUser(tx, uid)
          const pin = await createPin(tx, visibility as 'public' | 'private')
          await clearAuth(tx)
          const [before] = await tx`select to_jsonb(p) - 'updated_at' as row from public.pins p where pin_id = ${pin}`
          await asUser(tx, uid)
          await tx`savepoint s`
          const error = await expectError(() => tx.unsafe(`update public.pins set ${col} = ${value} where pin_id = $1`, [pin]))
          expect(error.code).toBe('42501')
          await tx`rollback to savepoint s`
          await tx`savepoint s2`
          const insert = await expectError(() => tx`insert into public.pins (pin_id, owner_id, pin_type, name, latitude, longitude, permit_required)
            values (gen_random_uuid(), ${uid}, 'normal', 'x', 1, 1, 'yes')`)
          expect(insert.code).toBe('42501')
          await tx`rollback to savepoint s2`
          await clearAuth(tx)
          const [after] = await tx`select to_jsonb(p) - 'updated_at' as row from public.pins p where pin_id = ${pin}`
          expect(after.row).toEqual(before.row)
        })
      }),
      { numRuns: RUNS },
    )
  })
})

describe('step C concurrency', () => {
  it('20 parallel publishes by one user accept exactly 10 (Requirement 29.1)', async () => {
    const email = `conc-${Date.now()}@example.test`
    const [{ id: uid }] = await sql`select tests.create_user(${email}) as id`
    const clients = Array.from({ length: 20 }, () => postgres(LOCAL_DB_URL, { max: 1, onnotice: () => {} }))
    try {
      const results = await Promise.allSettled(clients.map((c, i) => c.begin(async (tx) => {
        await tx`select tests.authenticate_as(${uid}::uuid)`
        await tx`select public.create_pin(${'Parallel ' + i}, 57.5, 15.5, 'unknown', null, null, 'public')`
      })))
      const ok = results.filter((r) => r.status === 'fulfilled').length
      const quota = results.filter((r) => r.status === 'rejected' && (r.reason as { code?: string }).code === 'FK001').length
      expect([ok, quota]).toEqual([10, 10])
      const [{ n }] = await sql`select count(*)::int as n from public.pins where owner_id = ${uid}`
      expect(n).toBe(10)
    } finally {
      await Promise.all(clients.map((c) => c.end()))
      await sql`delete from public.pins where owner_id = ${uid}`
      await sql`delete from public.pin_registry where owner_id = ${uid}`
      await sql`delete from auth.users where id = ${uid}`
    }
  })
})