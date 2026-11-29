/// <reference types="node" />
import { randomUUID } from 'node:crypto'
import type postgres from 'postgres'
import { openFl5Lab } from './fl5Lab.ts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// Never inherit the normal project's connection string. This suite commits synthetic rows.
const url = process.env.FL5_TEST_DB_URL
describe.skipIf(!url)('moderation on the explicitly disposable FL5 stack', () => {
  let sql: ReturnType<typeof postgres>
  beforeAll(async () => { sql = await openFl5Lab(url!) })
  afterAll(async () => { if (sql) await sql.end() })

  async function fixture() {
    const [users] = await sql<{ owner: string; visitor: string; admin: string }[]>`select tests.create_user(${randomUUID() + '@example.test'}) as owner,
      tests.create_user(${randomUUID() + '@example.test'}) as visitor,
      tests.create_user(${randomUUID() + '@example.test'}) as admin`
    await sql`select tests.make_admin(${users.admin})`
    const pin = await sql.begin(async tx => {
      await tx`select tests.authenticate_as(${users.owner})`
      const [p] = await tx`select public.create_pin('FL5 concurrency',53.9,-32,'no',null,null,'public') as id`
      return p.id as string
    })
    await sql.begin(async tx => {
      await tx`select tests.authenticate_as(${users.visitor})`
      await tx`select public.submit_content_report(${pin},null,'other','disposable fixture')`
    })
    const [c] = await sql`select id from private.mod_cases where pin_id=${pin}`
    const token = await sql.begin(async tx => {
      await tx`select tests.authenticate_as(${users.admin},'aal2')`
      const [prepared] = await tx`select public.moderation_prepare(${c.id},'delete_copies',(d->>'version')::int,d->>'target_stamp')->>'token' as token
        from public.moderation_case(${c.id}) d`
      return prepared.token as string
    })
    return { ...users, pin, id: c.id, token }
  }

  // Resolve only after PostgreSQL reports a real lock wait on the competing connection.
  async function waitForBlock(pid: number) {
    const deadline = Date.now() + 5000
    do {
      const [row] = await sql`select cardinality(pg_blocking_pids(${pid})) as n`
      if (row.n > 0) return
      await new Promise(resolve => setTimeout(resolve, 20))
    } while (Date.now() < deadline)
    throw new Error('The competing transaction never reached the row lock')
  }
  const tests = [
    { first: 'cascade', failure: 'pin_not_found' },
    { first: 'favourite', failure: 'impact_changed' },
  ] as const
  for (const { first, failure } of tests) it(first + ' commits first without a partial cascade', async () => {
    const f = await fixture()
    const remove = async (tx: postgres.TransactionSql) => {
      await tx`select tests.authenticate_as(${f.admin},'aal2')`
      await tx`select public.moderation_execute(${f.id},${f.token},${'DELETE ' + f.id},'concurrency test')`
    }
    const save = async (tx: postgres.TransactionSql) => {
      await tx`select tests.authenticate_as(${f.visitor})`
      await tx`select public.favorite_pin(${f.pin})`
    }
    let losing!: Promise<string>
    await sql.begin(async tx => {
      await (first === 'cascade' ? remove : save)(tx)
      let ready!: (pid: number) => void
      const pid = new Promise<number>(resolve => { ready = resolve })
      losing = sql.begin(async other => {
        await other`set local lock_timeout='8s'`
        const [backend] = await other`select pg_backend_pid() as pid`
        ready(backend.pid)
        await (first === 'cascade' ? save : remove)(other)
        return 'unexpected success'
      }).catch((err: Error) => err.message)
      await waitForBlock(await pid)
    })
    expect(await losing).toContain(failure)
    const [snapshot] = await sql`select exists(select from public.pins where pin_id=${f.pin}) as original,
      (select count(*)::int from public.pins where original_pin_id=${f.pin}) as copies,
      (select status from private.mod_cases where id=${f.id}) as status`
    expect(snapshot).toEqual(first === 'cascade' ? { original: false, copies: 0, status: 'resolved' } :
      { original: true, copies: 1, status: 'new' })
  }, 20000)
})
