/// <reference types="node" />
import postgres from 'postgres'

// Local stack only. The default is the well-known local development URL that
// `supabase start` prints; it is not a secret and never points at a cloud project.
export const LOCAL_DB_URL = process.env.SUPABASE_DB_URL_LOCAL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'

if (!/@(127\.0\.0\.1|localhost):/.test(LOCAL_DB_URL)) {
  throw new Error('test:db only runs against the local Supabase stack')
}

export const sql = postgres(LOCAL_DB_URL, { max: 4, onnotice: () => {} })

export type Tx = postgres.TransactionSql

class Rollback extends Error {}

/** Runs `fn` in a transaction that is always rolled back, so iterations never leak data. */
export async function withRollback<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  let result: T | undefined
  try {
    await sql.begin(async (tx) => {
      result = await fn(tx)
      throw new Rollback()
    })
  } catch (error) {
    if (!(error instanceof Rollback)) throw error
  }
  return result as T
}

export async function createUser(tx: Tx, email: string, confirmed = true, username: string | null = null): Promise<string> {
  const [row] = await tx`select tests.create_user(${email}, ${confirmed}, ${username}) as id`
  return row.id as string
}

/** Sets JWT claims without switching role (for calling private helpers as the owner). */
export async function setClaims(tx: Tx, uid: string | null, aal: 'aal1' | 'aal2' = 'aal1'): Promise<void> {
  await tx`select tests.set_claims(${uid}::uuid, ${aal})`
}

/** Acts as a signed-in user (role authenticated) for the rest of the transaction. */
export async function asUser(tx: Tx, uid: string, aal: 'aal1' | 'aal2' = 'aal1'): Promise<void> {
  await tx`select tests.authenticate_as(${uid}::uuid, ${aal})`
}

/** Acts as a Guest (role anon). */
export async function asAnon(tx: Tx): Promise<void> {
  await tx`select tests.as_anon()`
}

export async function clearAuth(tx: Tx): Promise<void> {
  await tx`select tests.clear_auth()`
}

/** Runs a query that must fail and returns the SQLSTATE and message. */
export async function expectError(run: () => Promise<unknown>): Promise<{ code: string; message: string }> {
  try {
    await run()
  } catch (error) {
    const e = error as { code?: string; message?: string }
    return { code: e.code ?? '', message: e.message ?? '' }
  }
  throw new Error('expected the query to fail')
}