import { beforeAll, afterAll, describe, it } from 'vitest'
import { checkPublicReaders } from '../../../scripts/compendium/tests/read-api.mjs'
import { openFl5Lab } from './fl5Lab.ts'
import { disposableHttpClients } from './disposableHttpClients.ts'

const connection = process.env.FL5_TEST_DB_URL
const workdir = process.env.FL5_TEST_STACK
describe.skipIf(!connection || !workdir)('B1 public catalogue on the disposable Supabase stack', () => {
  let sql: Awaited<ReturnType<typeof openFl5Lab>>
  beforeAll(async () => {
    sql = await openFl5Lab(connection!)
  })
  afterAll(async () => {
    await sql?.end()
  })
  it('serves only releases to guests and authenticated users and denies direct writes', async () => {
    const { account, publicClient } = disposableHttpClients(workdir!)
    const member = await account()
    try {
      await checkPublicReaders(sql, [publicClient(), member.client])
    } finally {
      await sql`delete from auth.users where id=${member.id}`
    }
  })
})
