import { describe, expect, it, vi } from 'vitest'
import {
  computeTargetSize,
  HEIC_UNSUPPORTED_MESSAGE,
  isHeicFile,
  MAX_INPUT_BYTES,
  prepareImage,
  PrepareImageError,
  TOO_LARGE_INPUT_MESSAGE,
  TOO_LARGE_OUTPUT_MESSAGE,
  UNSUPPORTED_TYPE_MESSAGE,
  type PrepareDeps,
} from './prepareImage'

const file = (type: string, name = 'p.jpg', size = 1000) => new File([new Uint8Array(size)], name, { type })

function deps(width: number, height: number, outputSize = 500): PrepareDeps & { encodeJpeg: ReturnType<typeof vi.fn> } {
  return {
    decode: vi.fn(async () => ({ width, height, close: vi.fn() })),
    encodeJpeg: vi.fn(async () => new Blob([new Uint8Array(outputSize)], { type: 'image/jpeg' })),
  }
}

describe('computeTargetSize', () => {
  it.each([
    [4000, 3000, { width: 2048, height: 1536 }],
    [3000, 4000, { width: 1536, height: 2048 }],
    [2048, 2048, { width: 2048, height: 2048 }],
    [2049, 100, { width: 2048, height: 100 }],
    [800, 600, { width: 800, height: 600 }], // never upscaled
    [100000, 10, { width: 2048, height: 1 }], // at least one pixel
  ])('%i x %i -> %j', (w, h, expected) => {
    expect(computeTargetSize(w, h)).toEqual(expected)
  })

  it('never exceeds 2048 on either side', () => {
    for (const [w, h] of [[2049, 2049], [8191, 4097], [4097, 8191], [12000, 3]]) {
      const t = computeTargetSize(w, h)
      expect(Math.max(t.width, t.height)).toBeLessThanOrEqual(2048)
    }
  })
})

describe('isHeicFile', () => {
  it('recognises HEIC by type or, when the type is empty, by extension', () => {
    expect(isHeicFile({ type: 'image/heic', name: 'a' })).toBe(true)
    expect(isHeicFile({ type: 'image/heif', name: 'a' })).toBe(true)
    expect(isHeicFile({ type: '', name: 'IMG_1.HEIC' })).toBe(true)
    expect(isHeicFile({ type: 'image/jpeg', name: 'a.heic' })).toBe(false)
  })
})

describe('prepareImage', () => {
  it('downscales a large photo to at most 2048 px and returns a JPEG', async () => {
    const d = deps(4000, 3000)
    const result = await prepareImage(file('image/jpeg'), d)
    expect(result).toMatchObject({ width: 2048, height: 1536, contentType: 'image/jpeg' })
    expect(d.encodeJpeg).toHaveBeenCalledWith(expect.anything(), 2048, 1536, 0.9)
  })

  it('keeps a small photo at its size and frees the decoded image', async () => {
    const close = vi.fn()
    const d: PrepareDeps = {
      decode: async () => ({ width: 640, height: 480, close }),
      encodeJpeg: async () => new Blob([new Uint8Array(10)]),
    }
    expect(await prepareImage(file('image/png', 'p.png'), d)).toMatchObject({ width: 640, height: 480 })
    expect(close).toHaveBeenCalled()
  })

  it('rejects unsupported types without decoding', async () => {
    const d = deps(10, 10)
    await expect(prepareImage(file('image/gif', 'a.gif'), d)).rejects.toThrow(UNSUPPORTED_TYPE_MESSAGE)
    await expect(prepareImage(file('application/pdf', 'a.pdf'), d)).rejects.toBeInstanceOf(PrepareImageError)
    expect(d.decode).not.toHaveBeenCalled()
  })

  it('rejects input above 10 MB without decoding', async () => {
    const d = deps(10, 10)
    await expect(prepareImage(file('image/jpeg', 'big.jpg', MAX_INPUT_BYTES + 1), d)).rejects.toThrow(TOO_LARGE_INPUT_MESSAGE)
    expect(d.decode).not.toHaveBeenCalled()
  })

  it('gives the HEIC message when the browser cannot decode HEIC', async () => {
    const d: PrepareDeps = { decode: vi.fn(async () => Promise.reject(new Error('nope'))), encodeJpeg: vi.fn() }
    await expect(prepareImage(file('image/heic', 'a.heic'), d)).rejects.toThrow(HEIC_UNSUPPORTED_MESSAGE)
    expect(HEIC_UNSUPPORTED_MESSAGE).toBe("This browser can't read HEIC photos yet. Please choose a JPEG, PNG or WebP photo.")
  })

  it('decodes HEIC when the browser can (Safari)', async () => {
    expect(await prepareImage(file('image/heic', 'a.heic'), deps(3000, 2000))).toMatchObject({ width: 2048, height: 1365 })
  })

  it('reports a damaged non-HEIC file as unreadable', async () => {
    const d: PrepareDeps = { decode: vi.fn(async () => Promise.reject(new Error('bad'))), encodeJpeg: vi.fn() }
    await expect(prepareImage(file('image/jpeg'), d)).rejects.toThrow(/couldn't be read/)
  })

  it('rejects an output that stays above 10 MB, after one retry with lower quality', async () => {
    const d = deps(2000, 2000, MAX_INPUT_BYTES + 1)
    await expect(prepareImage(file('image/jpeg'), d)).rejects.toThrow(TOO_LARGE_OUTPUT_MESSAGE)
    expect(d.encodeJpeg).toHaveBeenCalledTimes(2)
  })
})
