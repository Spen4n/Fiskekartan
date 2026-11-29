// Both integration suites commit fixtures, exclusively in the explicitly marked FL5 database.
import postgres from 'postgres'

export async function openFl5Lab(connection: string) {
  const target = new URL(connection)
  if (!['localhost', '127.0.0.1'].includes(target.hostname) || target.port !== '55322' || target.pathname !== '/postgres')
    throw new Error('FL5 tests require the isolated loopback test database on port 55322')
  const sql = postgres(connection, { max: 5, connect_timeout: 4 })
  try {
    const [row] = await sql`select to_regclass('tests.fl5_disposable') is not null as lab`
    if (!row.lab) throw new Error('Missing FL5 disposable project marker')
    return sql
  } catch (error) {
    await sql.end()
    throw error
  }
}
