// Pure image helpers for process-upload: no Deno or browser APIs, so Vitest can test them.
// Everything here works on the raw bytes BEFORE any decoder runs (Requirement 17.5/17.6, D-39):
// format sniffing, header dimensions, truncation detection, EXIF orientation, pixel rotation
// and a check that the produced WebP carries no metadata chunks.

export type Format = 'jpeg' | 'png' | 'webp'
export type Img = { data: Uint8ClampedArray; width: number; height: number }

export const MAX_SIDE = 2048

const ascii = (b: Uint8Array, o: number, n: number) => String.fromCharCode(...b.subarray(o, o + n))

/** Sniffs JPEG, PNG and WebP. HEIC and everything else return null (HEIC is converted in the browser, D-39). */
export function sniff(b: Uint8Array): Format | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg'
  if (b.length >= 8 && b[0] === 0x89 && ascii(b, 1, 3) === 'PNG' && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'png'
  if (b.length >= 12 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'webp'
  return null
}

/** Reads width and height from the file header without decoding. Null when the header is malformed. */
export function readDimensions(b: Uint8Array, f: Format): { width: number; height: number } | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  try {
    if (f === 'png') {
      if (b.length < 24 || ascii(b, 12, 4) !== 'IHDR') return null
      return { width: v.getUint32(16), height: v.getUint32(20) }
    }
    if (f === 'jpeg') {
      let o = 2
      while (o + 4 <= b.length) {
        if (b[o] !== 0xff) return null
        const marker = b[o + 1]
        if (marker === 0xff) { o += 1; continue } // fill byte
        if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) { o += 2; continue } // standalone markers
        if (marker === 0xd9 || marker === 0xda) return null // end of image or scan before any frame header
        const len = v.getUint16(o + 2)
        if (len < 2) return null
        const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
        if (isSof) {
          if (o + 9 > b.length) return null
          return { height: v.getUint16(o + 5), width: v.getUint16(o + 7) }
        }
        o += 2 + len
      }
      return null
    }
    // webp: the first chunk after "WEBP" decides the layout.
    if (b.length < 30) return null
    const fourcc = ascii(b, 12, 4)
    if (fourcc === 'VP8X') {
      const u24 = (o: number) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)
      return { width: u24(24) + 1, height: u24(27) + 1 }
    }
    if (fourcc === 'VP8 ') {
      if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null
      return { width: v.getUint16(26, true) & 0x3fff, height: v.getUint16(28, true) & 0x3fff }
    }
    if (fourcc === 'VP8L') {
      if (b[20] !== 0x2f) return null
      const bits = v.getUint32(21, true)
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 }
    }
  } catch {
    return null
  }
  return null
}

/**
 * True when the container is complete. Decoders such as mozjpeg fill in missing data, so a
 * truncated file would otherwise be accepted (spike E0 finding). JPEG must end with EOI
 * (trailing zero padding tolerated), PNG must reach a well-formed IEND chunk, and the WebP
 * RIFF size must match the byte length exactly.
 */
export function isComplete(b: Uint8Array, f: Format): boolean {
  if (f === 'jpeg') {
    let end = b.length
    while (end > 0 && b[end - 1] === 0) end--
    return end >= 4 && b[end - 2] === 0xff && b[end - 1] === 0xd9
  }
  if (f === 'png') {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
    let o = 8
    while (o + 12 <= b.length) {
      const len = v.getUint32(o)
      if (o + 12 + len > b.length) return false
      if (ascii(b, o + 4, 4) === 'IEND') return len === 0
      o += 12 + len
    }
    return false
  }
  const riff = new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(4, true)
  return riff + 8 === b.length
}

/** Names of metadata chunks in a WebP file ('EXIF', 'XMP ', 'ICCP'); empty for a clean file. */
export function webpMetadataChunks(b: Uint8Array): string[] {
  const found: string[] = []
  if (sniff(b) !== 'webp') return found
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  let o = 12
  while (o + 8 <= b.length) {
    const id = ascii(b, o, 4)
    const len = v.getUint32(o + 4, true)
    if (id === 'EXIF' || id === 'XMP ' || id === 'ICCP') found.push(id)
    o += 8 + len + (len & 1)
  }
  return found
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
    if (u16(e) === 0x0112) {
      const o = u16(e + 8)
      return o >= 1 && o <= 8 ? o : 1
    }
  }
  return 1
}

/** EXIF orientation 1 to 8 of the file; 1 when absent or unreadable. */
export function orientation(b: Uint8Array, f: Format): number {
  try {
    if (f === 'jpeg') {
      let o = 2
      while (o + 4 < b.length && b[o] === 0xff) {
        const marker = b[o + 1], len = (b[o + 2] << 8) | b[o + 3]
        if (marker === 0xe1 && ascii(b, o + 4, 6) === 'Exif\0\0') return tiffOrientation(b.subarray(o + 10, o + 2 + len))
        if (marker === 0xda) break
        o += 2 + len
      }
    } else if (f === 'png') {
      let o = 8
      while (o + 8 < b.length) {
        const len = new DataView(b.buffer, b.byteOffset + o).getUint32(0)
        if (ascii(b, o + 4, 4) === 'eXIf') return tiffOrientation(b.subarray(o + 8, o + 8 + len))
        o += 12 + len
      }
    } else {
      let o = 12
      while (o + 8 < b.length) {
        const len = new DataView(b.buffer, b.byteOffset + o).getUint32(4, true)
        if (ascii(b, o, 4) === 'EXIF') {
          const t = b.subarray(o + 8, o + 8 + len)
          return tiffOrientation(ascii(b, o + 8, 6) === 'Exif\0\0' ? t.subarray(6) : t)
        }
        o += 8 + len + (len & 1)
      }
    }
  } catch {
    return 1
  }
  return 1
}

/** Applies EXIF orientation 1-8 to RGBA pixels. */
export function orient(img: Img, o: number): Img {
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
