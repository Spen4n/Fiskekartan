import { randomUUID } from 'node:crypto'
import { afterAll, expect, it } from 'vitest'
import { asAnon, asUser, sql } from './harness.ts'
import { cleanupTestRows } from './testCleanup.ts'

const owners: string[] = []
afterAll(async () => {
  if (owners.length) {
    await cleanupTestRows(owners)
    await sql`delete from auth.users where id = any(${owners}::uuid[])`
  }
  await sql.end()
})

async function fixture() {
  const [u] = await sql`select tests.create_user(${'pin-edit-' + randomUUID() + '@example.test'}) as id`
  owners.push(u.id)
  const [p] = await sql.begin(async tx => {
    await asUser(tx, u.id)
    return await tx`select public.create_pin('Before',57.5,15.5,'no',null,'Public version','public') as id`
  })
  // Preserve PostgreSQL's microseconds. JavaScript Date truncates to milliseconds.
  const [row] = await sql`select updated_at::text as stamp from public.pins where pin_id = ${p.id}`
  return { owner: u.id, pin: p.id, stamp: row.stamp }
}

it('a guest sees the old public edit until commit, then the pin disappears', async () => {
  const { owner, pin, stamp } = await fixture()
  async function guestSnapshot() {
    return sql.begin(async reader => {
      await asAnon(reader)
      return await reader`select name, description from public.pins where pin_id = ${pin}`
    })
  }
  await sql.begin(async writer => {
    await asUser(writer, owner)
    await writer`select public.save_pin_edit(${pin}, gen_random_uuid(), ${stamp}, 'private',
      '{"name":"After","description":"Private version","note":"Owner note"}','{}','{}',array[100])`
    // A different connection takes an ordinary RLS-filtered read while the writer is still open.
    expect(await guestSnapshot()).toEqual([{ name: 'Before', description: 'Public version' }])
  })
  expect(await guestSnapshot()).toHaveLength(0)
})

it('two editors competing for the seventh slot leave exactly one new reservation', async () => {
  const { owner, pin, stamp } = await fixture()
  await sql`select tests.add_active_image(${pin}, ${owner}, n) from generate_series(0,5) n`
  const save = () => sql.begin(async tx => {
    await asUser(tx, owner)
    return await tx`select public.save_pin_edit(${pin}, gen_random_uuid(), ${stamp}, 'private', '{}','{}','{}',array[100])`
  })
  const results = await Promise.allSettled([save(), save()])
  expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1)
  const refused = results.find(r => r.status === 'rejected')
  expect(refused?.reason.message).toContain('edit_conflict')
  const [slots] = await sql`select count(*)::int as total,
    count(*) filter (where slot_state = 'reserved')::int as reserved from public.pin_images where pin_id = ${pin}`
  expect(slots).toEqual({ total: 7, reserved: 1 })
})
