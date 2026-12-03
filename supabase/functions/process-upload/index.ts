// process-upload (accounts-and-pins task 18.3; Baseline 6.4 with D-39 and D-40, Requirement 17).
//
// The Web_Client calls this after the raw file reached uploads-raw. The function checks the
// caller's JWT and that the caller uploaded the image, claims a processing lease, validates the
// raw bytes (magic bytes, header dimensions, completeness) BEFORE decoding, decodes, applies the
// EXIF orientation, encodes WebP q80 without metadata (no server downscaling, no HEIC) and
// writes pin-images/{image_id}/{token}.webp with upsert:false only while at least 60 s of the
// 3-minute lease remain. Then it activates the image.
//
// Error handling (design "Processing Lease and Retry"):
//   permanent (image_invalid, image_too_large) -> fail_image, HTTP 422
//   transient (exception, storage 5xx, lease nearly over) -> release_image_processing, HTTP 503
// Tokens, JWTs and signed URLs are never logged.
//
// verify_jwt stays at its default (true): users call this with their own JWT, which the platform
// check accepts. The function validates the JWT again with auth.getUser (checks the session is
// still valid) and then compares the caller with the image's uploader.
import { createClient } from '@supabase/supabase-js'
import { privilegedKeyWithLegacyFallback } from '../_shared/keys.ts'
import * as jd from '@jsquash/jpeg/decode.js'
import * as pd from '@jsquash/png/decode.js'
import * as wd from '@jsquash/webp/decode.js'
import * as we from '@jsquash/webp/encode.js'
import { isComplete, type Format, type Img, MAX_SIDE, orient, orientation, readDimensions, sniff, webpMetadataChunks } from './imageMeta.ts'

// Deno has no ImageData; jSquash returns and accepts this shape.
class ImageDataPolyfill {
  data: Uint8ClampedArray; width: number; height: number; colorSpace = 'srgb'
  constructor(data: Uint8ClampedArray | number, width: number, height?: number) {
    if (typeof data === 'number') { this.width = data; this.height = width; this.data = new Uint8ClampedArray(data * width * 4) }
    else { this.data = data; this.width = width; this.height = height ?? data.length / 4 / width }
  }
}
;(globalThis as Record<string, unknown>).ImageData ??= ImageDataPolyfill

// ---- codecs: pinned versions, WASM fetched at the pinned version and verified by SHA-256 ----
// Open item before publishing (design: "WASM bundled and pinned"): bundle these files with the
// function (static_files) instead of fetching them from jsDelivr at cold start.
const CDN = 'https://cdn.jsdelivr.net/npm'
const WASM = {
  jpegDec: { path: '@jsquash/jpeg@1.6.0/codec/dec/mozjpeg_dec.wasm', sha256: 'a7c4b12169817e779ff4af137981393ae924944e167ad1bd95747c9199162d3e' },
  pngDec: { path: '@jsquash/png@3.1.1/codec/pkg/squoosh_png_bg.wasm', sha256: '263d6e658808a74b72a1a99c5cc1d619237e70c150db6e41d5d84d3d117ab9be' },
  webpDec: { path: '@jsquash/webp@1.5.0/codec/dec/webp_dec.wasm', sha256: '30fb52fa2a80166d25ba7debf902218904ba1f05ccce9f959f722beff9e2f344' },
  webpEnc: { path: '@jsquash/webp@1.5.0/codec/enc/webp_enc_simd.wasm', sha256: '39c279269ec1163b987b6d69749458e3d5b03b9585f58b6ca5455b76b504a305' },
}
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')
async function compileWasm(w: { path: string; sha256: string }): Promise<WebAssembly.Module> {
  const res = await fetch(`${CDN}/${w.path}`)
  if (!res.ok) throw new Error(`wasm fetch failed (${res.status})`)
  const bytes = await res.arrayBuffer()
  if (hex(await crypto.subtle.digest('SHA-256', bytes)) !== w.sha256) throw new Error('wasm checksum mismatch')
  return WebAssembly.compile(bytes)
}
// Lazy per-codec initialisation: a worker only holds the WASM memory of the codecs it uses.
// A failed initialisation is not cached, so a later request can try again.
function once<T>(f: () => Promise<T>): () => Promise<T> {
  let p: Promise<T> | null = null
  return () => (p ??= f().catch((e) => { p = null; throw e }))
}
type Decode = (b: ArrayBuffer) => Promise<Img>
const decoders: Record<Format, () => Promise<Decode>> = {
  jpeg: once(async () => { await jd.init(await compileWasm(WASM.jpegDec)); return jd.default as unknown as Decode }),
  png: once(async () => { await pd.init(await compileWasm(WASM.pngDec)); return pd.default as unknown as Decode }),
  webp: once(async () => { await wd.init(await compileWasm(WASM.webpDec)); return wd.default as unknown as Decode }),
}
const webpEncoder = once(async () => {
  await we.init(await compileWasm(WASM.webpEnc))
  return we.default as unknown as (i: Img, o?: object) => Promise<ArrayBuffer>
})

// ---- errors and responses ----------------------------------------------------------
/** Permanent input problem: the image is failed (fail_image) and the client sees 422. */
class Permanent extends Error {
  constructor(readonly code: 'image_invalid' | 'image_too_large') { super(code) }
}
const MAX_RAW_BYTES = 10 * 1024 * 1024
const LEASE_MARGIN_MS = 60_000
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const UUID_RE = new RegExp(`^${UUID}$`, 'i')
const RAW_PATH_RE = new RegExp(`^${UUID}/${UUID}$`, 'i')

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '600',
}
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
const transient = () => json(503, { error: 'processing_failed_transient' })
const errName = (e: unknown) => (e instanceof Error ? e.name : typeof e)

// ---- processing ----------------------------------------------------------------------
/** Validates, decodes, orients and encodes. Throws Permanent for bad input, anything else is transient. */
async function convert(bytes: Uint8Array): Promise<Uint8Array> {
  if (bytes.length === 0 || bytes.length > MAX_RAW_BYTES) throw new Permanent('image_invalid')
  const format = sniff(bytes) // HEIC and unknown formats are not accepted here (D-39)
  if (!format) throw new Permanent('image_invalid')
  const dims = readDimensions(bytes, format)
  if (!dims || dims.width < 1 || dims.height < 1) throw new Permanent('image_invalid')
  if (Math.max(dims.width, dims.height) > MAX_SIDE) throw new Permanent('image_too_large')
  // Decoders repair truncated files, so completeness is checked on the container first.
  if (!isComplete(bytes, format)) throw new Permanent('image_invalid')

  const decode = await decoders[format]() // codec initialisation problems are transient
  let img: Img
  try {
    img = await decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    if (e instanceof RangeError || /memory|alloc/i.test(msg)) throw e // resource problem, not a bad file
    throw new Permanent('image_invalid')
  }
  if (img.width !== dims.width || img.height !== dims.height) throw new Permanent('image_invalid')

  img = orient(img, orientation(bytes, format))
  const encode = await webpEncoder()
  const out = new Uint8Array(await encode(img, { quality: 80 }))
  // The encoder writes only the bitstream; verify instead of assuming (Requirement 17.6).
  if (sniff(out) !== 'webp' || webpMetadataChunks(out).length > 0) throw new Error('unexpected encoder output')
  return out
}

async function handle(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' })

  const url = Deno.env.get('SUPABASE_URL')
  const serviceKey = privilegedKeyWithLegacyFallback()
  if (!url || !serviceKey) return json(500, { error: 'not_configured' })

  const jwt = /^Bearer\s+(.+)$/i.exec(req.headers.get('Authorization') ?? '')?.[1]
  if (!jwt) return json(401, { error: 'not_authenticated' })

  const sb = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data: userData, error: userError } = await sb.auth.getUser(jwt)
  if (userError || !userData.user) return json(401, { error: 'not_authenticated' })
  const userId = userData.user.id

  let rawId: unknown
  try {
    const text = await req.text()
    if (text.length > 1000) return json(400, { error: 'invalid_request' })
    rawId = (JSON.parse(text) as { image_id?: unknown }).image_id
  } catch {
    return json(400, { error: 'invalid_request' })
  }
  if (typeof rawId !== 'string' || !UUID_RE.test(rawId)) return json(400, { error: 'invalid_request' })
  const id = rawId.toLowerCase()

  // Check the uploader BEFORE claiming, so a stranger can neither take nor hold a lease.
  const { data: row, error: rowError } = await sb.from('images').select('uploader_id').eq('image_id', id).maybeSingle()
  if (rowError) { console.error('process-upload: uploader lookup failed', rowError.code); return transient() }
  if (!row) return json(404, { error: 'image_not_found' })
  if (row.uploader_id !== userId) return json(403, { error: 'not_owner' })

  const { data: claim, error: claimError } = await sb.rpc('claim_image_processing', { p_image_id: id })
  if (claimError || !claim) { console.error('process-upload: claim failed', claimError?.code); return transient() }
  switch (claim.result) {
    case 'already_active': return json(200, { status: 'active', image_id: id }) // idempotent retry
    case 'processing_in_progress': {
      const wait = Math.ceil((Date.parse(claim.lease_until) - Date.now()) / 1000) + 1
      return json(409, { error: 'processing_in_progress', retry_after_seconds: Math.min(180, Math.max(1, Number.isFinite(wait) ? wait : 180)) })
    }
    case 'failed': return claim.reason === 'slot_gone' ? json(410, { error: 'image_removed' }) : json(422, { error: 'processing_failed' })
    case 'claimed': break
    default: return json(404, { error: 'image_not_found' })
  }

  const token: string = claim.token
  const leaseUntil = Date.parse(claim.lease_until)
  const release = async () => {
    const { error } = await sb.rpc('release_image_processing', { p_image_id: id, p_token: token })
    if (error) console.error('process-upload: release failed', error.code)
  }
  try {
    if (claim.uploader_id !== userId || !RAW_PATH_RE.test(claim.raw_path)) { await release(); return json(403, { error: 'not_owner' }) }

    const { data: blob, error: dlError } = await sb.storage.from('uploads-raw').download(claim.raw_path)
    if (dlError || !blob) {
      const status = (dlError as { statusCode?: string; status?: number } | null)
      const missing = status?.statusCode === '404' || status?.status === 404 || /not found/i.test(dlError?.message ?? '')
      if (missing) { await release(); return json(404, { error: 'upload_missing' }) }
      throw new Error('raw download failed')
    }

    let webp: Uint8Array
    try {
      webp = await convert(new Uint8Array(await blob.arrayBuffer()))
    } catch (e) {
      if (!(e instanceof Permanent)) throw e
      const { error } = await sb.rpc('fail_image', { p_image_id: id, p_token: token })
      if (error) console.error('process-upload: fail_image failed', error.code)
      return json(422, { error: e.code })
    }

    // Write only while at least 60 s of the lease remain (D-40).
    if (!Number.isFinite(leaseUntil) || leaseUntil - Date.now() < LEASE_MARGIN_MS) { await release(); return transient() }

    const path = `${id}/${token}.webp`
    const { error: upError } = await sb.storage.from('pin-images').upload(path, webp, { contentType: 'image/webp', cacheControl: '600', upsert: false })
    if (upError) throw new Error('upload failed')

    const { data: act, error: actError } = await sb.rpc('activate_image', { p_image_id: id, p_token: token, p_storage_path: path })
    if (actError || !act) throw new Error('activate failed') // outcome unknown: keep the file, release the lease
    const removeOwnFile = async () => {
      const { error } = await sb.storage.from('pin-images').remove([path])
      if (error) console.error('process-upload: cleanup of own file failed') // the reconciler removes strays
    }
    switch (act.result) {
      case 'activated':
      case 'already_active': return json(200, { status: 'active', image_id: id })
      case 'slot_gone': await removeOwnFile(); return json(410, { error: 'image_removed' })
      case 'refused':
        await removeOwnFile()
        if (act.status === 'active') return json(200, { status: 'active', image_id: id }) // another attempt won
        if (act.status === 'pending') return transient() // lease lost; the client may retry once
        return json(410, { error: 'image_removed' })
      default: await removeOwnFile(); return json(404, { error: 'image_not_found' })
    }
  } catch (e) {
    console.error('process-upload: transient failure', errName(e))
    // An uploaded file whose activation outcome is unknown is kept on purpose: it may be the
    // active file. A stray one is removed by the reconciler (Requirement 20.10).
    await release().catch(() => {})
    return transient()
  }
}

Deno.serve(async (req) => {
  try {
    return await handle(req)
  } catch (e) {
    console.error('process-upload: unhandled', errName(e))
    return transient()
  }
})
