// E0 runner (task 16): node spikes/image-processing/run.mjs
// Local stack only. Keys are read from `supabase status` in memory and never written.
import { execSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'

const raw = execSync('npx supabase status -o json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
const st = JSON.parse(raw.slice(raw.indexOf('{')))
const API = st.API_URL
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(API)) throw new Error('local stack only')
const ANON = st.ANON_KEY ?? st.PUBLISHABLE_KEY
const SERVICE = st.SERVICE_ROLE_KEY ?? st.SECRET_KEY
const FN = `${API}/functions/v1/e0-image-spike`
const dir = new URL('./', import.meta.url)
mkdirSync(new URL('samples/', dir), { recursive: true })
mkdirSync(new URL('out/', dir), { recursive: true })
const results = { samples: [], processing: [], negative: [], storage: {}, notes: [] }

async function call(action, body, params = '') {
  const r = await fetch(`${FN}?action=${action}${params}`, { method: 'POST', headers: { Authorization: `Bearer ${ANON}` }, body })
  return r
}
const has = (b, s) => Buffer.from(b).includes(Buffer.from(s, 'latin1'))

// 1. Samples: JPEG, PNG, WebP at 12 MP (4032 x 3024) with EXIF orientation 6 and GPS.
const samples = []
for (const [format, w, h, o] of [['jpeg', 1200, 900, 1], ['jpeg', 2048, 1536, 6], ['png', 2048, 1536, 6], ['webp', 2048, 1536, 6], ['jpeg', 1536, 2048, 8], ['jpeg', 3000, 2250, 6], ['png', 3000, 2250, 6], ['webp', 3000, 2250, 6], ['jpeg', 4032, 3024, 6]]) {
  const name = `synthetic-${w}x${h}-o${o}.${format === 'jpeg' ? 'jpg' : format}`
  const path = new URL(`samples/${name}`, dir)
  if (!existsSync(path)) {
    const r = await call('generate', null, `&format=${format}&w=${w}&h=${h}&orientation=${o}`)
    if (!r.ok) { results.samples.push({ name, generateFailed: r.status, body: (await r.text()).slice(0, 160) }); continue }
    writeFileSync(path, Buffer.from(await r.arrayBuffer()))
  }
  const b = readFileSync(path)
  results.samples.push({ name, bytes: b.length, hasExif: has(b, 'Exif') || has(b, 'eXIf') || has(b, 'EXIF'), orientation: o })
  samples.push({ name, format, o, b })
}
// Public HEIC test file from the libheif repository (not an iPhone photo).
const heicPath = new URL('samples/libheif-example.heic', dir)
if (!existsSync(heicPath)) {
  const r = await fetch('https://raw.githubusercontent.com/strukturag/libheif/v1.19.8/examples/example.heic')
  if (r.ok) writeFileSync(heicPath, Buffer.from(await r.arrayBuffer()))
  else results.notes.push(`libheif example.heic download failed: ${r.status}`)
}
if (existsSync(heicPath)) {
  const b = readFileSync(heicPath)
  results.samples.push({ name: 'libheif-example.heic', bytes: b.length, hasExif: has(b, 'Exif'), orientation: 'container' })
  samples.push({ name: 'libheif-example.heic', format: 'heic', o: 0, b })
}

// 2. Processing: three runs each; the first run of the worker includes codec init.
for (const s of samples) {
  const runs = []
  let check = null
  for (let i = 0; i < 3; i++) {
    const t = performance.now()
    const r = await call('process', s.b)
    const wall = performance.now() - t
    if (!r.ok) { runs.push({ error: r.status, body: (await r.text()).slice(0, 200) }); break }
    const out = Buffer.from(await r.arrayBuffer())
    const m = JSON.parse(r.headers.get('x-e0-metrics'))
    runs.push({ wallMs: +wall.toFixed(0), ...m.ms, rssMB: m.rssMB })
    if (i === 0) {
      writeFileSync(new URL(`out/${s.name}.webp`, dir), out)
      const probe = await (await call('probe', out)).json()
      const red = (c) => c[0] > 180 && c[1] < 80 && c[2] < 80
      // Stored top-left quarter is red. Orientation 6 -> shown top-right; 8 -> bottom-left; 1 -> top-left.
      const expected = { 6: 'tr', 8: 'bl', 1: 'tl' }[s.o]
      check = {
        outBytes: out.length, outWidth: m.outWidth, outHeight: m.outHeight, maxSide: Math.max(m.outWidth, m.outHeight),
        isWebp: out.subarray(0, 4).toString('latin1') === 'RIFF' && out.subarray(8, 12).toString('latin1') === 'WEBP',
        metadataFree: !has(out, 'EXIF') && !has(out, 'Exif') && !has(out, 'XMP ') && !has(out, 'ICCP') && !out.subarray(12, 16).equals(Buffer.from('VP8X')),
        gpsBytesGone: !Buffer.from(out).includes(Buffer.from([0x3b, 0, 0, 0, 1, 0, 0, 0, 0x14, 0, 0, 0])),
        orientationApplied: expected ? red(probe[expected]) && !['tl', 'tr', 'bl', 'br'].filter((k) => k !== expected).some((k) => red(probe[k])) : 'n/a',
        reportedOrientation: m.orientation, corners: probe,
      }
    }
  }
  results.processing.push({ name: s.name, format: s.format, inBytes: s.b.length, check, runs })
}

// 3. Negative: wrong magic bytes and a truncated JPEG.
for (const [name, body] of [['text-as-jpeg', Buffer.from('not an image at all, just text')], ['truncated-jpeg', samples[0].b.subarray(0, 4096)]]) {
  const r = await call('process', body)
  results.negative.push({ name, status: r.status, body: (await r.text()).slice(0, 120) })
}

// 4. Storage (PV-3 signed upload URL lifetime, upsert:false). Temporary local bucket.
const S = `${API}/storage/v1`
const sh = { Authorization: `Bearer ${SERVICE}`, apikey: SERVICE }
await fetch(`${S}/bucket`, { method: 'POST', headers: { ...sh, 'content-type': 'application/json' }, body: JSON.stringify({ id: 'e0-spike', name: 'e0-spike', public: false }) })
const sign = await fetch(`${S}/object/upload/sign/e0-spike/raw/test.webp`, { method: 'POST', headers: sh })
const signed = await sign.json()
const token = signed.token ?? new URL(signed.url, API).searchParams.get('token')
const payload = token ? JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()) : null
results.storage.signedUploadStatus = sign.status
results.storage.signedUploadLifetimeSeconds = payload ? payload.exp - payload.iat : null
const up = (b) => fetch(`${S}/object/upload/sign/e0-spike/raw/test.webp?token=${token}`, { method: 'PUT', headers: { 'content-type': 'image/webp', 'x-upsert': 'false' }, body: b })
const u1 = await up(Buffer.from('first')); const u2 = await up(Buffer.from('second'))
results.storage.signedUploadFirst = u1.status
results.storage.signedUploadSecondSamePath = u2.status
const put = (b) => fetch(`${S}/object/e0-spike/processed/a.webp`, { method: 'POST', headers: { ...sh, 'content-type': 'image/webp', 'x-upsert': 'false' }, body: b })
const p1 = await put(Buffer.from('one')); const p2 = await put(Buffer.from('two'))
results.storage.serviceUploadFirst = p1.status
results.storage.serviceUploadSecondUpsertFalse = p2.status
const keep = await fetch(`${S}/object/e0-spike/processed/a.webp`, { headers: sh })
results.storage.contentAfterSecondUpload = await keep.text()
await fetch(`${S}/object/e0-spike`, { method: 'DELETE', headers: { ...sh, 'content-type': 'application/json' }, body: JSON.stringify({ prefixes: ['raw/test.webp', 'processed/a.webp'] }) })
await fetch(`${S}/bucket/e0-spike`, { method: 'DELETE', headers: sh })

writeFileSync(new URL('out/results.json', dir), JSON.stringify(results, null, 2))
console.log(JSON.stringify(results, (k, v) => (k === 'corners' ? undefined : v), 1))