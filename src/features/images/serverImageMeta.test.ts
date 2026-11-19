import { describe, expect, it } from 'vitest'
import { isComplete, orient, orientation, readDimensions, sniff, webpMetadataChunks } from '../../../supabase/functions/process-upload/imageMeta.ts'

const bytes = (...parts: (number[] | string)[]) =>
  Uint8Array.from(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)))
const u32be = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
const u32le = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255]
const u24le = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255]

const png = (w: number, h: number, withIend = true) =>
  bytes([0x89], 'PNG', [0x0d, 0x0a, 0x1a, 0x0a], u32be(13), 'IHDR', u32be(w), u32be(h), [8, 6, 0, 0, 0], u32be(0),
    ...(withIend ? [u32be(0), 'IEND', u32be(0)] : []))
const jpeg = (w: number, h: number, withEoi = true) =>
  bytes([0xff, 0xd8], [0xff, 0xc0, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0], [0xff, 0xda, 0, 2, 1, 2, 3], ...(withEoi ? [[0xff, 0xd9]] : []))
const webpX = (w: number, h: number, extra: (number[] | string)[] = []) => {
  const body = bytes('WEBP', 'VP8X', u32le(10), [0, 0, 0, 0], u24le(w - 1), u24le(h - 1), ...extra)
  return bytes('RIFF', u32le(body.length), [...body])
}

describe('server image header checks', () => {
  it('sniffs JPEG, PNG and WebP, and rejects HEIC and text', () => {
    expect(sniff(jpeg(1, 1))).toBe('jpeg')
    expect(sniff(png(1, 1))).toBe('png')
    expect(sniff(webpX(1, 1))).toBe('webp')
    expect(sniff(bytes([0, 0, 0, 24], 'ftypheic', [0, 0, 0, 0]))).toBeNull()
    expect(sniff(bytes('hello world, not an image'))).toBeNull()
  })

  it('reads dimensions without decoding, including above the limit', () => {
    expect(readDimensions(png(2049, 100), 'png')).toEqual({ width: 2049, height: 100 })
    expect(readDimensions(jpeg(300, 2049), 'jpeg')).toEqual({ width: 300, height: 2049 })
    expect(readDimensions(webpX(4000, 3000), 'webp')).toEqual({ width: 4000, height: 3000 })
    expect(readDimensions(jpeg(10, 10).subarray(0, 8), 'jpeg')).toBeNull()
  })

  it('detects truncated containers', () => {
    expect(isComplete(jpeg(8, 8), 'jpeg')).toBe(true)
    expect(isComplete(jpeg(8, 8, false), 'jpeg')).toBe(false)
    expect(isComplete(png(8, 8), 'png')).toBe(true)
    expect(isComplete(png(8, 8, false), 'png')).toBe(false)
    const w = webpX(8, 8)
    expect(isComplete(w, 'webp')).toBe(true)
    expect(isComplete(w.subarray(0, w.length - 2), 'webp')).toBe(false)
  })

  it('finds EXIF and XMP chunks in a WebP and accepts a clean one', () => {
    expect(webpMetadataChunks(webpX(8, 8))).toEqual([])
    expect(webpMetadataChunks(webpX(8, 8, ['EXIF', u32le(2), [1, 2]]))).toEqual(['EXIF'])
  })

  it('reads EXIF orientation from a JPEG and rotates pixels', () => {
    const tiff = bytes('II', [0x2a, 0], u32le(8), [1, 0], [0x12, 0x01, 3, 0], u32le(1), [6, 0, 0, 0], u32le(0))
    const seg = bytes([0xff, 0xe1], [(tiff.length + 8) >> 8, (tiff.length + 8) & 255], 'Exif\0\0', [...tiff])
    const file = bytes([0xff, 0xd8], [...seg], [0xff, 0xda, 0, 2], [0xff, 0xd9])
    expect(orientation(file, 'jpeg')).toBe(6)
    // 2x1 image [A, B] rotated 90 degrees clockwise becomes 1x2 [A; B].
    const img = { data: Uint8ClampedArray.from([1, 0, 0, 255, 2, 0, 0, 255]), width: 2, height: 1 }
    const out = orient(img, 6)
    expect([out.width, out.height]).toEqual([1, 2])
    expect([...out.data]).toEqual([1, 0, 0, 255, 2, 0, 0, 255])
  })
})
