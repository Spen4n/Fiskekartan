/// <reference types="node" />
// Storage policy tests against the REAL local Storage API (accounts-and-pins task 18.8,
// Requirement 21). SQL-level checks of the helpers and policies live in
// supabase/tests/database/00600_storage.test.sql; this file only checks what a client can do
// over HTTP through Kong. URL and keys are read at runtime from `supabase status -o env` and are
// never written to disk. Test data is created through the Auth admin API, PostgREST, the Edge
// Functions and (for rows the pipeline would write) the local database, and removed in afterAll.
import { execSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { deflateSync } from 'node:zlib'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { sql } from './harness.ts'
import { deleteTestRows, findTestRows } from './testCleanup.ts'

let API = ''
let ANON = ''
let SERVICE = ''

type Actor = { name: string; token: string }
type Res = { status: number; ok: boolean; headers: Headers; body: Buffer }

async function call(path: string, opts: { method?: string; token?: string; json?: unknown; form?: FormData; raw?: Uint8Array; headers?: Record<string, string> } = {}): Promise<Res> {
  const headers: Record<string, string> = { apikey: ANON, Authorization: `Bearer ${opts.token ?? ANON}`, ...opts.headers }
  let body: RequestInit['body']
  if (opts.json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(opts.json) }
  else if (opts.form) body = opts.form
  else if (opts.raw) body = opts.raw as unknown as RequestInit['body']
  const res = await fetch(`${API}${path}`, { method: opts.method ?? 'GET', headers, body })
  return { status: res.status, ok: res.ok, headers: res.headers, body: Buffer.from(await res.arrayBuffer()) }
}
const jsonOf = (r: Res) => JSON.parse(r.body.toString('utf8') || 'null')

// ---- in-memory image bytes ----------------------------------------------------------------
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
function crc32(b: Buffer): number { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}
/** A valid 16x16 RGB PNG. */
function makePng(): Buffer {
  const w = 16, h = 16
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2
  const raw = Buffer.alloc((w * 3 + 1) * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w * 3; x++) raw[y * (w * 3 + 1) + 1 + x] = (x * 7 + y * 13) & 0xff
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
/** Bytes for objects that are placed directly in pin-images; Storage checks only the MIME type. */
const FAKE_WEBP = Buffer.from('RIFF\x0c\x00\x00\x00WEBPVP8 ', 'latin1')

// ---- fixtures and cleanup ---------------------------------------------------------------------
const userIds: string[] = []
const imageIds: string[] = []
const objects: { bucket: string; path: string }[] = []
const stamp = Date.now().toString(36)

async function makeUser(label: string): Promise<Actor & { id: string }> {
  const email = `storage-${label}-${stamp}@example.test`
  const password = `pw-${randomUUID()}`
  const created = await call('/auth/v1/admin/users', { method: 'POST', token: SERVICE, json: { email, password, email_confirm: true, user_metadata: { username: `st_${label}_${stamp}`.slice(0, 20) } } })
  expect(created.status, 'admin create user').toBe(200)
  const id = jsonOf(created).id as string
  userIds.push(id)
  const login = await call('/auth/v1/token?grant_type=password', { method: 'POST', json: { email, password } })
  expect(login.status, 'sign in').toBe(200)
  return { id, name: label, token: jsonOf(login).access_token as string }
}
async function rpc(actor: Actor, fn: string, args: object): Promise<string> {
  const r = await call(`/rest/v1/rpc/${fn}`, { method: 'POST', token: actor.token, json: args })
  expect(r.status, `${fn}: ${r.body.toString('utf8')}`).toBe(200)
  return jsonOf(r) as string
}
const putObject = async (bucket: string, path: string, bytes: Uint8Array, type: string) => {
  objects.push({ bucket, path })
  const r = await call(`/storage/v1/object/${bucket}/${path}`, { method: 'POST', token: SERVICE, raw: bytes, headers: { 'Content-Type': type, 'x-upsert': 'true' } })
  expect(r.status, 'service upload').toBe(200)
}
/** An active image on a pin, with its processed object in pin-images (what the pipeline leaves behind). */
async function activeImage(pinId: string, uploader: string): Promise<{ id: string; path: string }> {
  const id = randomUUID(), path = `${id}/${randomUUID()}.webp`
  imageIds.push(id)
  await sql`insert into public.images (image_id, uploader_id, uploaded_to_pin_id, storage_path, status, upload_window_ends_at)
            values (${id}, ${uploader}, ${pinId}, ${path}, 'active', now())`
  await sql`insert into public.pin_images (pin_id, image_id, sort_order, slot_state)
            values (${pinId}, ${id}, (select coalesce(max(sort_order) + 1, 0) from public.pin_images where pin_id = ${pinId}), 'active')`
  await putObject('pin-images', path, FAKE_WEBP, 'image/webp')
  return { id, path }
}
const read = (a: Actor | null, bucket: string, path: string) => call(`/storage/v1/object/authenticated/${bucket}/${path}`, { token: a?.token })

let owner: Actor & { id: string }, other: Actor & { id: string }
const guest: null = null
let publicPin = '', privatePin = '', copyPin = '', pendingPin = ''
let publicImg = { id: '', path: '' }, privateImg = publicImg, copyImg = publicImg, pendingPath = '', blockedPath = ''

beforeAll(async () => {
  const env = Object.fromEntries(
    execSync('npx supabase status -o env', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split(/\r?\n/)
      .map((l) => /^([A-Z0-9_]+)="?(.*?)"?$/.exec(l)).filter((m): m is RegExpExecArray => !!m).map((m) => [m[1], m[2]]))
  API = env.API_URL; ANON = env.ANON_KEY; SERVICE = env.SERVICE_ROLE_KEY
  if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(API) || !ANON || !SERVICE) throw new Error('local Supabase stack not running')

  owner = await makeUser('own')
  other = await makeUser('oth')
  publicPin = await rpc(owner, 'create_pin', { p_name: 'Public spot', p_latitude: 57.5, p_longitude: 15.5, p_permit_required: 'yes', p_visibility: 'public' })
  privatePin = await rpc(owner, 'create_pin', { p_name: 'Private spot', p_latitude: 57.51, p_longitude: 15.51, p_permit_required: 'yes', p_visibility: 'private' })
  copyPin = await rpc(other, 'favorite_pin', { p_original_id: publicPin })

  publicImg = await activeImage(publicPin, owner.id)
  privateImg = await activeImage(privatePin, owner.id)
  copyImg = await activeImage(copyPin, other.id)

  // pending: slot reserved, no processed file in the database, but an object exists at a would-be path.
  // The reserved slot lives on its own private pin: on publicPin it would block the private->public toggle
  // (trigger pins_publish_pending raises uploads_pending) and leave publicPin private for later tests.
  pendingPin = await rpc(owner, 'create_pin', { p_name: 'Pending spot', p_latitude: 57.52, p_longitude: 15.52, p_permit_required: 'yes', p_visibility: 'private' })
  const pendingId = randomUUID()
  imageIds.push(pendingId)
  await sql.begin(async (tx) => { // a reserved slot must be created in the transaction of its image
    await tx`insert into public.images (image_id, uploader_id, uploaded_to_pin_id, raw_path, status, upload_window_ends_at)
             values (${pendingId}, ${owner.id}, ${pendingPin}, ${`${owner.id}/${pendingId}`}, 'pending', now() + interval '2 hours')`
    await tx`insert into public.pin_images (pin_id, image_id, sort_order, slot_state) values (${pendingPin}, ${pendingId}, 1, 'reserved')`
  })
  pendingPath = `${pendingId}/${randomUUID()}.webp`
  await putObject('pin-images', pendingPath, FAKE_WEBP, 'image/webp')

  // blocked: was active on the public pin, then removed by the uploader (file not yet purged)
  const blocked = await activeImage(publicPin, owner.id)
  await sql`delete from public.pin_images where image_id = ${blocked.id}`
  await sql`update public.images set status = 'blocked', blocked_reason = 'uploader', blocked_at = now() where image_id = ${blocked.id}`
  blockedPath = blocked.path
})

afterAll(async () => {
  try {
    for (const o of objects) await call(`/storage/v1/object/${o.bucket}`, { method: 'DELETE', token: SERVICE, json: { prefixes: [o.path] } }).catch(() => {})
    // An uploaded image may be created by the pipeline, so the rows are looked up by uploader as well.
    if (userIds.length || imageIds.length) {
      const rows = await findTestRows(userIds, imageIds)
      for (const row of await sql`select storage_path from public.images where image_id = any(${rows.images}::uuid[]) and storage_path is not null`.catch(() => []))
        await call('/storage/v1/object/pin-images', { method: 'DELETE', token: SERVICE, json: { prefixes: [row.storage_path] } }).catch(() => {})
      for (const row of await sql`select raw_path from public.images where image_id = any(${rows.images}::uuid[]) and raw_path is not null`.catch(() => []))
        await call('/storage/v1/object/uploads-raw', { method: 'DELETE', token: SERVICE, json: { prefixes: [row.raw_path] } }).catch(() => {})
      await deleteTestRows(rows)
      for (const id of userIds) await call(`/auth/v1/admin/users/${id}`, { method: 'DELETE', token: SERVICE }).catch(() => {})
    }
  } finally {
    await sql.end()
  }
})

describe('Storage API: reads of pin-images (Requirements 21.1, 21.2, 21.3)', () => {
  it('public pin: owner, other user and Guest can read an active image', async () => {
    for (const who of [owner, other, guest]) expect((await read(who, 'pin-images', publicImg.path)).status).toBe(200)
  })
  it('private pin: only the owner can read an active image', async () => {
    expect((await read(owner, 'pin-images', privateImg.path)).status).toBe(200)
    for (const who of [other, guest]) expect((await read(who, 'pin-images', privateImg.path)).ok).toBe(false)
  })
  it('favourite copy: only the copy owner can read its image', async () => {
    expect((await read(other, 'pin-images', copyImg.path)).status).toBe(200)
    for (const who of [owner, guest]) expect((await read(who, 'pin-images', copyImg.path)).ok).toBe(false)
  })
  // D-42 (task 30.2, Requirements 14.15, 16.10, 21.9): an inherited image is readable only while its
  // original pin is readable. The copy owner holds a slot of the original's image (as favorite_pin copies it).
  it('copy owner reads an inherited image while the original is public, not while it is private, and again when public', async () => {
    await sql`insert into public.pin_images (pin_id, image_id, sort_order, slot_state)
              values (${copyPin}, ${publicImg.id}, (select coalesce(max(sort_order) + 1, 0) from public.pin_images where pin_id = ${copyPin}), 'active')`
    const sign = (who: Actor, path: string) => call(`/storage/v1/object/sign/pin-images/${path}`, { method: 'POST', token: who.token, json: { expiresIn: 600 } })
    const setVisibility = async (v: 'private' | 'public') => {
      const r = await call('/rest/v1/rpc/set_pin_visibility', { method: 'POST', token: owner.token, json: { p_pin_id: publicPin, p_visibility: v } })
      expect(r.status, r.body.toString('utf8')).toBe(204)
    }
    expect((await read(other, 'pin-images', publicImg.path)).status, 'public: copy owner reads').toBe(200)
    const issued = jsonOf(await sign(other, publicImg.path)).signedURL as string // issued while access exists
    try {
      await setVisibility('private')
      expect((await read(owner, 'pin-images', publicImg.path)).status, 'private: the owner still reads').toBe(200)
      expect((await read(other, 'pin-images', publicImg.path)).ok, 'private: copy owner download refused').toBe(false)
      expect((await sign(other, publicImg.path)).ok, 'private: copy owner cannot create a signed URL').toBe(false)
      expect((await read(guest, 'pin-images', publicImg.path)).ok, 'private: Guest refused').toBe(false)
      // Known limitation (Requirement 21.7): a signed URL that was issued earlier stays valid until it expires (10 minutes).
      expect((await fetch(`${API}/storage/v1${issued}`)).status, 'an already issued signed URL keeps working until expiry').toBe(200)
    } finally {
      await setVisibility('public')
    }
    expect((await read(other, 'pin-images', publicImg.path)).status, 'public again: access returns').toBe(200)
    expect((await sign(other, publicImg.path)).status).toBe(200)
    expect((await read(guest, 'pin-images', publicImg.path)).status).toBe(200)
  })
  it('pending and blocked image objects are unreadable for everyone, owner included', async () => {
    for (const path of [pendingPath, blockedPath]) {
      expect((await read(SERVICE_ACTOR(), 'pin-images', path)).status, 'object exists').toBe(200)
      for (const who of [owner, other, guest]) expect((await read(who, 'pin-images', path)).ok).toBe(false)
    }
  })
  it('listing pin-images shows only objects the caller may read', async () => {
    const prefix = (p: string) => p.split('/')[0]
    const list = async (who: Actor | null, p: string) =>
      jsonOf(await call('/storage/v1/object/list/pin-images', { method: 'POST', token: who?.token, json: { prefix: prefix(p), limit: 10 } })) as { name: string }[]
    expect((await list(owner, privateImg.path)).length).toBe(1)
    expect((await list(other, privateImg.path)).length).toBe(0)
    expect((await list(guest, privateImg.path)).length).toBe(0)
    expect((await list(guest, publicImg.path)).length).toBe(1)
    expect((await list(guest, blockedPath)).length).toBe(0)
  })
})

function SERVICE_ACTOR(): Actor { return { name: 'service', token: SERVICE } }

describe('Storage API: uploads-raw is never readable (Requirement 21.5)', () => {
  let rawPath = ''
  let token = ''
  beforeAll(async () => {
    const png = makePng()
    const r = await call('/functions/v1/request-upload', { method: 'POST', token: owner.token, json: { pin_id: privatePin, content_type: 'image/png', byte_size: png.length } })
    expect(r.status, r.body.toString('utf8')).toBe(200)
    const j = jsonOf(r) as { image_id: string; path: string; token: string }
    imageIds.push(j.image_id); objects.push({ bucket: 'uploads-raw', path: j.path })
    rawPath = j.path; token = j.token
    const up = await uploadSigned(rawPath, token, png)
    expect(up.status, up.body.toString('utf8')).toBe(200)
  })

  it('owner, other user and Guest cannot download, list or sign the owner’s own raw upload', async () => {
    expect((await read(SERVICE_ACTOR(), 'uploads-raw', rawPath)).status, 'object exists').toBe(200)
    for (const who of [owner, other, guest]) {
      expect((await read(who, 'uploads-raw', rawPath)).ok).toBe(false)
      const list = await call('/storage/v1/object/list/uploads-raw', { method: 'POST', token: who?.token, json: { prefix: rawPath.split('/')[0], limit: 10 } })
      expect(list.ok ? jsonOf(list) : []).toEqual([])
      expect((await call(`/storage/v1/object/sign/uploads-raw/${rawPath}`, { method: 'POST', token: who?.token, json: { expiresIn: 600 } })).ok).toBe(false)
      expect((await call(`/storage/v1/object/info/uploads-raw/${rawPath}`, { token: who?.token })).ok).toBe(false)
    }
  })
})

const uploadSigned = (path: string, token: string, bytes: Uint8Array, bucket = 'uploads-raw') => {
  const form = new FormData()
  form.append('cacheControl', '3600')
  form.append('', new Blob([bytes as unknown as ArrayBuffer], { type: 'image/png' }))
  return call(`/storage/v1/object/upload/sign/${bucket}/${path}?token=${encodeURIComponent(token)}`, { method: 'PUT', form })
}

describe('Storage API: clients cannot write (Requirement 21.4)', () => {
  it('authenticated and anon cannot upload, update, remove or move in pin-images', async () => {
    const newPath = `${randomUUID()}/${randomUUID()}.webp`
    objects.push({ bucket: 'pin-images', path: newPath })
    for (const who of [owner, other, guest]) {
      const h = { 'Content-Type': 'image/webp' }
      expect((await call(`/storage/v1/object/pin-images/${newPath}`, { method: 'POST', token: who?.token, raw: FAKE_WEBP, headers: h })).ok, 'insert').toBe(false)
      expect((await call(`/storage/v1/object/pin-images/${publicImg.path}`, { method: 'PUT', token: who?.token, raw: FAKE_WEBP, headers: h })).ok, 'update').toBe(false)
      expect((await call(`/storage/v1/object/pin-images/${publicImg.path}`, { method: 'POST', token: who?.token, raw: FAKE_WEBP, headers: { ...h, 'x-upsert': 'true' } })).ok, 'upsert').toBe(false)
      expect((await call('/storage/v1/object/move', { method: 'POST', token: who?.token, json: { bucketId: 'pin-images', sourceKey: publicImg.path, destinationKey: newPath } })).ok, 'move').toBe(false)
      expect((await call('/storage/v1/object/copy', { method: 'POST', token: who?.token, json: { bucketId: 'pin-images', sourceKey: publicImg.path, destinationKey: newPath } })).ok, 'copy').toBe(false)
    }
    // State unchanged: the original is still there and nothing was created at the new path.
    expect((await read(guest, 'pin-images', publicImg.path)).status).toBe(200)
    expect((await read(SERVICE_ACTOR(), 'pin-images', newPath)).ok).toBe(false)
    const [{ n }] = await sql`select count(*)::int as n from storage.objects where bucket_id = 'pin-images' and name = ${publicImg.path}`
    expect(n).toBe(1)
  })

  it('direct upload to uploads-raw without a signed upload URL is rejected for users and Guests', async () => {
    const path = `${owner.id}/${randomUUID()}`
    objects.push({ bucket: 'uploads-raw', path })
    for (const who of [owner, other, guest]) {
      const r = await call(`/storage/v1/object/uploads-raw/${path}`, { method: 'POST', token: who?.token, raw: makePng(), headers: { 'Content-Type': 'image/png' } })
      expect(r.ok).toBe(false)
    }
    const [{ n }] = await sql`select count(*)::int as n from storage.objects where bucket_id = 'uploads-raw' and name = ${path}`
    expect(n).toBe(0)
  })

  it('remove really leaves the object in place (the call may answer 200 with an empty list)', async () => {
    for (const who of [owner, other, guest]) await call('/storage/v1/object/pin-images', { method: 'DELETE', token: who?.token, json: { prefixes: [publicImg.path, privateImg.path] } })
    const [{ n }] = await sql`select count(*)::int as n from storage.objects where bucket_id = 'pin-images' and name = any(${[publicImg.path, privateImg.path]})`
    expect(n).toBe(2)
  })
})

describe('Storage API: signed upload URL is bound to one path (Requirement 21.4)', () => {
  it('the token from request-upload works only for its own path', async () => {
    const png = makePng()
    const ask = async () => {
      const r = await call('/functions/v1/request-upload', { method: 'POST', token: owner.token, json: { pin_id: privatePin, content_type: 'image/png', byte_size: png.length } })
      expect(r.status, r.body.toString('utf8')).toBe(200)
      const j = jsonOf(r) as { image_id: string; path: string; token: string }
      imageIds.push(j.image_id); objects.push({ bucket: 'uploads-raw', path: j.path })
      return j
    }
    const a = await ask(), b = await ask()
    // token of A on the path of B and on an unreserved path: rejected, nothing is stored
    const stray = `${owner.id}/${randomUUID()}`
    objects.push({ bucket: 'uploads-raw', path: stray })
    expect((await uploadSigned(b.path, a.token, png)).ok).toBe(false)
    expect((await uploadSigned(stray, a.token, png)).ok).toBe(false)
    const stored = await sql`select name from storage.objects where bucket_id = 'uploads-raw' and name = any(${[a.path, b.path, stray]})`
    expect(stored.length).toBe(0)
    // the same token on its own path works
    expect((await uploadSigned(a.path, a.token, png)).status).toBe(200)
    const after = await sql`select name from storage.objects where bucket_id = 'uploads-raw' and name = any(${[a.path, b.path, stray]})`
    expect(after.map((r) => r.name)).toEqual([a.path])
  })
})

describe('Storage API: configuration examples (Requirement 21.6)', () => {
  it('a signed read URL with expiresIn 600 works, expires in about 10 minutes and needs no login', async () => {
    const r = await call(`/storage/v1/object/sign/pin-images/${privateImg.path}`, { method: 'POST', token: owner.token, json: { expiresIn: 600 } })
    expect(r.status).toBe(200)
    const signedURL = jsonOf(r).signedURL as string
    const jwt = new URL(`${API}/storage/v1${signedURL}`).searchParams.get('token') ?? ''
    const exp = JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString()).exp as number
    expect(Math.abs(exp - (Date.now() / 1000 + 600))).toBeLessThan(60)
    const get = await fetch(`${API}/storage/v1${signedURL}`) // no apikey, no Authorization
    expect(get.status).toBe(200)
    // Signing is itself a read: other users and Guests cannot sign a private image.
    for (const who of [other, guest]) expect((await call(`/storage/v1/object/sign/pin-images/${privateImg.path}`, { method: 'POST', token: who?.token, json: { expiresIn: 600 } })).ok).toBe(false)
  })

  // Cache-Control is set by process-upload (`cacheControl: '600'`, see supabase/functions/process-upload/index.ts).
  // This test runs the real function on a generated PNG and checks the stored object. It needs the
  // edge runtime and internet access to jsDelivr (codec WASM is fetched at cold start).
  it('process-upload stores the processed WebP with Cache-Control max-age=600 and activates it', async () => {
    const png = makePng()
    const r = await call('/functions/v1/request-upload', { method: 'POST', token: owner.token, json: { pin_id: publicPin, content_type: 'image/png', byte_size: png.length } })
    expect(r.status, r.body.toString('utf8')).toBe(200)
    const j = jsonOf(r) as { image_id: string; path: string; token: string }
    imageIds.push(j.image_id); objects.push({ bucket: 'uploads-raw', path: j.path })
    expect((await uploadSigned(j.path, j.token, png)).status).toBe(200)
    const p = await call('/functions/v1/process-upload', { method: 'POST', token: owner.token, json: { image_id: j.image_id } })
    expect(p.status, p.body.toString('utf8')).toBe(200)
    const [img] = await sql`select storage_path, status from public.images where image_id = ${j.image_id}`
    expect(img.status).toBe('active')
    objects.push({ bucket: 'pin-images', path: img.storage_path })
    const [meta] = await sql`select metadata from storage.objects where bucket_id = 'pin-images' and name = ${img.storage_path}`
    expect(meta.metadata.cacheControl).toBe('max-age=600')
    expect(meta.metadata.mimetype).toBe('image/webp')
    for (const who of [owner, other, guest]) {
      const g = await read(who, 'pin-images', img.storage_path)
      expect(g.status).toBe(200)
      expect(g.headers.get('cache-control')).toContain('max-age=600')
      expect(g.body.subarray(0, 4).toString('ascii')).toBe('RIFF')
    }
  })
})
