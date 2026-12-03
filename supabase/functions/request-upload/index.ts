// request-upload (accounts-and-pins task 18.3, design deviation DD-1: new function).
//
// public.request_upload reserves an image slot and returns (image_id, sort_order, raw_path), but
// clients have no INSERT policy on uploads-raw and cannot create a signed upload URL themselves.
// This function closes the gap with the smallest possible surface:
//   1. verify the caller's JWT;
//   2. call public.request_upload with a client that carries the USER's JWT, so authentication,
//      ownership, content type, size and slot-limit checks all run as the user;
//   3. with the service role, sign an upload for exactly the raw_path the database returned.
// No other path can be signed: the path comes from the database, never from the request.
//
// An edit supplies reserved_image_id and signs that exact owner-checked slot through
// resume_pin_upload. New-pin uploads still reserve through request_upload.
// The response carries the signed upload token, not a URL: inside the local Docker network the
// Storage URL is not the browser's URL. The client uploads with
// supabase.storage.from('uploads-raw').uploadToSignedUrl(path, token, file).
// Tokens and JWTs are never logged.
import { createClient } from '@supabase/supabase-js'
import { privilegedKeyWithLegacyFallback, publicKeyWithLegacyFallback } from '../_shared/keys.ts'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const RAW_PATH_RE = /^[0-9a-f-]{36}\/[0-9a-f-]{36}$/i

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '600',
}
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

// Business and supplementary codes the client may see (docs/error-codes.md). Anything else is
// reported as a generic failure so raw database messages never leave the server.
const KNOWN: Record<string, number> = {
  not_authenticated: 401,
  not_owner: 403,
  image_limit_reached: 409,
  upload_unavailable: 409,
  invalid_content_type: 400,
  invalid_byte_size: 400,
}

async function handle(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' })

  const url = Deno.env.get('SUPABASE_URL')
  const serviceKey = privilegedKeyWithLegacyFallback()
  const anonKey = publicKeyWithLegacyFallback()
  if (!url || !serviceKey || !anonKey) return json(500, { error: 'not_configured' })

  const jwt = /^Bearer\s+(.+)$/i.exec(req.headers.get('Authorization') ?? '')?.[1]
  if (!jwt) return json(401, { error: 'not_authenticated' })

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data: userData, error: userError } = await admin.auth.getUser(jwt)
  if (userError || !userData.user) return json(401, { error: 'not_authenticated' })

  let body: { pin_id?: unknown; content_type?: unknown; byte_size?: unknown; reserved_image_id?: unknown }
  try {
    const text = await req.text()
    if (text.length > 1000) return json(400, { error: 'invalid_request' })
    body = JSON.parse(text)
  } catch {
    return json(400, { error: 'invalid_request' })
  }
  if (!body || typeof body.pin_id !== 'string' || !UUID_RE.test(body.pin_id)) return json(400, { error: 'invalid_request' })
  const resume = body.reserved_image_id !== undefined
  if (resume ? typeof body.reserved_image_id !== 'string' || !UUID_RE.test(body.reserved_image_id)
             : typeof body.content_type !== 'string' || typeof body.byte_size !== 'number' || !Number.isSafeInteger(body.byte_size)) {
    return json(400, { error: 'invalid_request' })
  }

  // Both RPCs use the caller's JWT. A resume only signs the existing reservation.
  const asUser = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${jwt}` } },
  })
  const { data, error } = resume
    ? await asUser.rpc('resume_pin_upload', { p_pin_id: body.pin_id, p_image_id: body.reserved_image_id })
    : await asUser.rpc('request_upload', {
        p_pin_id: body.pin_id, p_content_type: body.content_type, p_byte_size: body.byte_size,
      })
  if (error) {
    const status = KNOWN[error.message]
    if (status) return json(status, { error: error.message })
    console.error('request-upload: reservation failed', error.code)
    return json(500, { error: 'request_failed' })
  }
  const row = Array.isArray(data) ? data[0] : data
  if (!row || typeof row.raw_path !== 'string' || !RAW_PATH_RE.test(row.raw_path)) {
    console.error('request-upload: unexpected request_upload result')
    return json(500, { error: 'request_failed' })
  }

  const { data: signed, error: signError } = await admin.storage.from('uploads-raw').createSignedUploadUrl(row.raw_path)
  if (signError || !signed) {
    // The reservation stays; the 3-hour abandoned-upload job removes it if the client gives up.
    console.error('request-upload: signing failed')
    return json(503, { error: 'request_failed' })
  }
  return json(200, { image_id: row.image_id, sort_order: row.sort_order, path: row.raw_path, token: signed.token })
}

Deno.serve(async (req) => {
  try {
    return await handle(req)
  } catch (e) {
    console.error('request-upload: unhandled', e instanceof Error ? e.name : typeof e)
    return json(500, { error: 'request_failed' })
  }
})
