import * as jd from '@jsquash/jpeg/decode.js'
import * as je from '@jsquash/jpeg/encode.js'
import * as pd from '@jsquash/png/decode.js'
import * as pe from '@jsquash/png/encode.js'
import * as wd from '@jsquash/webp/decode.js'
import * as we from '@jsquash/webp/encode.js'
import * as rs from '@jsquash/resize'
import libheif from 'libheif-js/wasm-bundle.js'
// E0 spike (task 16): image processing in a local Supabase Edge Function.
// SPIKE ONLY: never deploy. Removed or replaced by `process-upload` in step E.
// Libraries are version-pinned; the WASM files are fetched from jsDelivr at
// the same pinned versions (owner-approved for local E0 testing).

// Deno has no ImageData; jSquash returns and accepts this shape.
class ImageDataPolyfill {
  data: Uint8ClampedArray; width: number; height: number; colorSpace = 'srgb'
  constructor(data: Uint8ClampedArray | number, width: number, height?: number) {
    if (typeof data === 'number') { this.width = data; this.height = width; this.data = new Uint8ClampedArray(data * width * 4) }
    else { this.data = data; this.width = width; this.height = height ?? data.length / 4 / width }
  }
}
;(globalThis as Record<string, unknown>).ImageData ??= ImageDataPolyfill

const CDN = 'https://cdn.jsdelivr.net/npm'
const V = { jpeg: '1.6.0', png: '3.1.1', webp: '1.5.0', resize: '2.1.1', heif: '1.23.5' }
const wasm = (path: string) => WebAssembly.compileStreaming(fetch(`${CDN}/${path}`))

type Img = { data: Uint8ClampedArray; width: number; height: number }
// Each codec is initialised lazily, so a worker only holds the WASM memory of
// the codecs it actually used (as the production process-upload would).
const once = <T,>(f: () => Promise<T>) => { let p: Promise<T> | null = null; return () => (p ??= f()) }
const jpegDecInit = once(async () => { await jd.init(await wasm(`@jsquash/jpeg@${V.jpeg}/codec/dec/mozjpeg_dec.wasm`)); return jd.default as (b: ArrayBuffer) => Promise<Img> })
const jpegEncInit = once(async () => { await je.init(await wasm(`@jsquash/jpeg@${V.jpeg}/codec/enc/mozjpeg_enc.wasm`)); return je.default as (i: Img, o?: object) => Promise<ArrayBuffer> })
const pngDecInit = once(async () => { await pd.init(await wasm(`@jsquash/png@${V.png}/codec/pkg/squoosh_png_bg.wasm`)); return pd.default as (b: ArrayBuffer) => Promise<Img> })
const pngEncInit = once(async () => { await pe.init(await wasm(`@jsquash/png@${V.png}/codec/pkg/squoosh_png_bg.wasm`)); return pe.default as (i: Img) => Promise<ArrayBuffer> })
const webpDecInit = once(async () => { await wd.init(await wasm(`@jsquash/webp@${V.webp}/codec/dec/webp_dec.wasm`)); return wd.default as (b: ArrayBuffer) => Promise<Img> })
const webpEncInit = once(async () => { await we.init(await wasm(`@jsquash/webp@${V.webp}/codec/enc/webp_enc_simd.wasm`)); return we.default as (i: Img, o?: object) => Promise<ArrayBuffer> })
const resizeInit = once(async () => { await rs.initResize(await wasm(`@jsquash/resize@${V.resize}/lib/resize/pkg/squoosh_resize_bg.wasm`)); return rs.default as (i: Img, o: object) => Promise<Img> })
async function loadCodecs() {
  return { jpegDec: (b: ArrayBuffer) => jpegDecInit().then((f) => f(b)), jpegEnc: (i: Img, o?: object) => jpegEncInit().then((f) => f(i, o)),
           pngDec: (b: ArrayBuffer) => pngDecInit().then((f) => f(b)), pngEnc: (i: Img) => pngEncInit().then((f) => f(i)),
           webpDec: (b: ArrayBuffer) => webpDecInit().then((f) => f(b)), webpEnc: (i: Img, o?: object) => webpEncInit().then((f) => f(i, o)),
           resize: (i: Img, o: object) => resizeInit().then((f) => f(i, o)) }
}
let heif: Promise<{ HeifDecoder: new () => { decode(b: Uint8Array): HeifImage[] } }> | null = null
interface HeifImage { get_width(): number; get_height(): number; display(t: Img, cb: (r: Img | null) => void): void; free?(): void }
function loadHeif() {
  heif ??= (async () => {
    return libheif as never
  })()
  return heif
}

// ---- format detection (magic bytes) ------------------------------------------------
export type Format = 'jpeg' | 'png' | 'webp' | 'heic'
function sniff(b: Uint8Array): Format | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg'
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png'
  const ascii = (o: number, n: number) => String.fromCharCode(...b.subarray(o, o + n))
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'webp'
  if (ascii(4, 4) === 'ftyp' && /^(heic|heix|hevc|hevx|mif1|msf1|heim|heis)$/.test(ascii(8, 4))) return 'heic'
  return null
}

// ---- EXIF orientation ------------------------------------------------------------
function tiffOrientation(t: Uint8Array): number {
  if (t.length < 8) return 1
  const le = t[0] === 0x49
  const v = new DataView(t.buffer, t.byteOffset, t.byteLength)
  const u16 = (o: number) => v.getUint16(o, le), u32 = (o: number) => v.getUint32(o, le)
  const ifd = u32(4)
  const n = u16(ifd)
  for (let i = 0; i < n; i++) {
    const e = ifd + 2 + i * 12
    if (u16(e) === 0x0112) return u16(e + 8)
  }
  return 1
}
function orientation(b: Uint8Array, f: Format): number {
  const ascii = (o: number, n: number) => String.fromCharCode(...b.subarray(o, o + n))
  if (f === 'jpeg') {
    let o = 2
    while (o + 4 < b.length && b[o] === 0xff) {
      const marker = b[o + 1], len = (b[o + 2] << 8) | b[o + 3]
      if (marker === 0xe1 && ascii(o + 4, 6) === 'Exif\0\0') return tiffOrientation(b.subarray(o + 10, o + 2 + len))
      if (marker === 0xda) break
      o += 2 + len
    }
  } else if (f === 'png') {
    let o = 8
    while (o + 8 < b.length) {
      const len = new DataView(b.buffer, b.byteOffset + o).getUint32(0)
      if (ascii(o + 4, 4) === 'eXIf') return tiffOrientation(b.subarray(o + 8, o + 8 + len))
      o += 12 + len
    }
  } else if (f === 'webp') {
    let o = 12
    while (o + 8 < b.length) {
      const len = new DataView(b.buffer, b.byteOffset + o).getUint32(4, true)
      if (ascii(o, 4) === 'EXIF') {
        const t = b.subarray(o + 8, o + 8 + len)
        return tiffOrientation(ascii(o + 8, 6) === 'Exif\0\0' ? t.subarray(6) : t)
      }
      o += 8 + len + (len & 1)
    }
  }
  return 1 // HEIC: libheif applies irot/imir itself
}

/** Applies EXIF orientation 1-8 to RGBA pixels. */
function orient(img: Img, o: number): Img {
  if (o <= 1 || o > 8) return img
  const { width: w, height: h, data } = img
  const swap = o >= 5
  const W = swap ? h : w, H = swap ? w : h
  const src = new Uint32Array(data.buffer, data.byteOffset, w * h)
  const dst = new Uint32Array(W * H)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let X = x, Y = y
    switch (o) {
      case 2: X = w - 1 - x; break
      case 3: X = w - 1 - x; Y = h - 1 - y; break
      case 4: Y = h - 1 - y; break
      case 5: X = y; Y = x; break
      case 6: X = h - 1 - y; Y = x; break
      case 7: X = h - 1 - y; Y = w - 1 - x; break
      case 8: X = y; Y = w - 1 - x; break
    }
    dst[Y * W + X] = src[y * w + x]
  }
  return { data: new Uint8ClampedArray(dst.buffer), width: W, height: H }
}

const MAX_SIDE = 2048
const memMB = () => {
  try { return +(Deno.memoryUsage().rss / 1048576).toFixed(1) } catch { return null }
}

async function processImage(bytes: Uint8Array) {
  const t0 = performance.now()
  const format = sniff(bytes)
  if (!format) return { error: 'unsupported_format' }
  const c = await loadCodecs()
  const tLoad = performance.now()
  let img: Img
  if (format === 'heic') {
    const lib = await loadHeif()
    const images = new lib.HeifDecoder().decode(bytes)
    if (!images.length) return { error: 'heic_no_image' }
    const im = images[0]
    const w = im.get_width(), h = im.get_height()
    img = await new Promise<Img>((resolve, reject) =>
      im.display({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }, (r) => r ? resolve(r) : reject(new Error('heic_decode'))))
  } else {
    const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
    img = format === 'jpeg' ? await c.jpegDec(ab) : format === 'png' ? await c.pngDec(ab) : await c.webpDec(ab)
  }
  const tDecode = performance.now()
  const o = orientation(bytes, format)
  img = orient(img, o)
  const tOrient = performance.now()
  const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height))
  const width = Math.round(img.width * scale), height = Math.round(img.height * scale)
  if (scale < 1) img = await c.resize(img as never, { width, height, method: 'lanczos3', premultiply: true, linearRGB: true })
  const tResize = performance.now()
  // WebP without metadata: jSquash writes only the VP8/VP8L bitstream.
  const out = new Uint8Array(await c.webpEnc(img as never, { quality: 80 }))
  const tEncode = performance.now()
  return {
    out, metrics: {
      format, orientation: o, inBytes: bytes.length, outBytes: out.length, outWidth: img.width, outHeight: img.height,
      ms: { codecInit: +(tLoad - t0).toFixed(1), decode: +(tDecode - tLoad).toFixed(1), orient: +(tOrient - tDecode).toFixed(1),
            resize: +(tResize - tOrient).toFixed(1), encode: +(tEncode - tResize).toFixed(1), total: +(tEncode - t0).toFixed(1) },
      rssMB: memMB(),
    },
  }
}

// ---- synthetic samples with EXIF orientation and GPS ------------------------------
function exifTiff(orient: number): Uint8Array {
  // Little-endian TIFF: IFD0 { Orientation, Make, GPSInfo -> GPS IFD { LatRef N, Lat 59/1 20/1 15/1 } }
  const b = new Uint8Array(128), v = new DataView(b.buffer)
  b.set([0x49, 0x49, 0x2a, 0x00]); v.setUint32(4, 8, true)
  v.setUint16(8, 3, true)
  const entry = (o: number, tag: number, type: number, count: number, value: number) => {
    v.setUint16(o, tag, true); v.setUint16(o + 2, type, true); v.setUint32(o + 4, count, true); v.setUint32(o + 8, value, true)
  }
  entry(10, 0x0112, 3, 1, orient)          // Orientation
  entry(22, 0x010f, 2, 4, 0x00435345)      // Make "ESC\0" (inline, 4 bytes)
  entry(34, 0x8825, 4, 1, 50)              // GPSInfo IFD at 50
  v.setUint32(46, 0, true)
  v.setUint16(50, 2, true)
  entry(52, 0x0001, 2, 2, 0x004e)          // GPSLatitudeRef "N"
  entry(64, 0x0002, 5, 3, 80)              // GPSLatitude at 80
  v.setUint32(76, 0, true)
  for (const [i, n] of [59, 20, 15].entries()) { v.setUint32(80 + i * 8, n, true); v.setUint32(84 + i * 8, 1, true) }
  return b.subarray(0, 104)
}
function crc32(buf: Uint8Array) {
  let c = ~0
  for (const x of buf) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)) }
  return ~c >>> 0
}
function withExif(f: Format, enc: Uint8Array, tiff: Uint8Array, w: number, h: number): Uint8Array {
  if (f === 'jpeg') {
    const seg = new Uint8Array(4 + 6 + tiff.length)
    seg.set([0xff, 0xe1, (seg.length - 2) >> 8, (seg.length - 2) & 0xff]); seg.set(new TextEncoder().encode('Exif\0\0'), 4); seg.set(tiff, 10)
    const out = new Uint8Array(enc.length + seg.length); out.set(enc.subarray(0, 2)); out.set(seg, 2); out.set(enc.subarray(2), 2 + seg.length)
    return out
  }
  if (f === 'png') {
    const chunk = new Uint8Array(12 + tiff.length), v = new DataView(chunk.buffer)
    v.setUint32(0, tiff.length); chunk.set(new TextEncoder().encode('eXIf'), 4); chunk.set(tiff, 8)
    v.setUint32(8 + tiff.length, crc32(chunk.subarray(4, 8 + tiff.length)))
    const ihdrEnd = 8 + 25
    const out = new Uint8Array(enc.length + chunk.length); out.set(enc.subarray(0, ihdrEnd)); out.set(chunk, ihdrEnd); out.set(enc.subarray(ihdrEnd), ihdrEnd + chunk.length)
    return out
  }
  // WebP: wrap the simple VP8 bitstream in an extended (VP8X) container with an EXIF chunk.
  const body = enc.subarray(12)
  const vp8x = new Uint8Array(18), x = new DataView(vp8x.buffer)
  vp8x.set(new TextEncoder().encode('VP8X')); x.setUint32(4, 10, true); vp8x[8] = 0x08 // EXIF flag
  const put24 = (o: number, n: number) => { vp8x[o] = n & 255; vp8x[o + 1] = (n >> 8) & 255; vp8x[o + 2] = (n >> 16) & 255 }
  put24(12, w - 1); put24(15, h - 1)
  const pad = tiff.length & 1
  const exif = new Uint8Array(8 + tiff.length + pad), e = new DataView(exif.buffer)
  exif.set(new TextEncoder().encode('EXIF')); e.setUint32(4, tiff.length, true); exif.set(tiff, 8)
  const total = 4 + vp8x.length + body.length + exif.length
  const out = new Uint8Array(8 + total), o = new DataView(out.buffer)
  out.set(new TextEncoder().encode('RIFF')); o.setUint32(4, total, true); out.set(new TextEncoder().encode('WEBP'), 8)
  out.set(vp8x, 12); out.set(body, 12 + vp8x.length); out.set(exif, 12 + vp8x.length + body.length)
  return out
}
/** A noisy photo-like test image; the top-left quarter is pure red to check orientation. */
function testImage(w: number, h: number): Img {
  const data = new Uint8ClampedArray(w * h * 4)
  let seed = 12345
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4
    seed = (seed * 1103515245 + 12345) >>> 0
    const n = (seed >>> 24) & 31
    if (x < w / 4 && y < h / 4) { data[i] = 230; data[i + 1] = 20; data[i + 2] = 20 }
    else { data[i] = (x * 255) / w * 0.6 + n; data[i + 1] = (y * 255) / h * 0.7 + n; data[i + 2] = 120 + n }
    data[i + 3] = 255
  }
  return { data, width: w, height: h }
}

Deno.serve(async (req) => {
  const url = new URL(req.url)
  const action = url.searchParams.get('action')
  try {
    if (action === 'generate') {
      const f = (url.searchParams.get('format') ?? 'jpeg') as Format
      const w = +(url.searchParams.get('w') ?? 4032), h = +(url.searchParams.get('h') ?? 3024)
      const o = +(url.searchParams.get('orientation') ?? 6)
      const c = await loadCodecs()
      const img = testImage(w, h)
      const enc = new Uint8Array(f === 'jpeg' ? await c.jpegEnc(img as never, { quality: 92 }) : f === 'png' ? await c.pngEnc(img as never) : await c.webpEnc(img as never, { quality: 90 }))
      return new Response(withExif(f, enc, exifTiff(o), w, h))
    }
    if (action === 'process') {
      const r = await processImage(new Uint8Array(await req.arrayBuffer()))
      if ('error' in r) return Response.json(r, { status: 415 })
      return new Response(r.out, { headers: { 'content-type': 'image/webp', 'x-e0-metrics': JSON.stringify(r.metrics) } })
    }
    if (action === 'probe') {
      // Decodes a WebP and returns the colour of the four corner regions.
      const c = await loadCodecs()
      const b = new Uint8Array(await req.arrayBuffer())
      const img = await c.webpDec(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))
      const at = (fx: number, fy: number) => { const i = (Math.floor(fy * img.height) * img.width + Math.floor(fx * img.width)) * 4; return [img.data[i], img.data[i + 1], img.data[i + 2]] }
      return Response.json({ width: img.width, height: img.height, tl: at(0.05, 0.05), tr: at(0.95, 0.05), bl: at(0.05, 0.95), br: at(0.95, 0.95) })
    }
    return Response.json({ versions: V }, { status: 400 })
  } catch (e) {
    return Response.json({ error: String((e as Error)?.message ?? e), rssMB: memMB() }, { status: 500 })
  }
})