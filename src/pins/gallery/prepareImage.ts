// Client-side image preparation (D-39, Requirement 17): decode, apply the EXIF orientation,
// downscale to at most 2048 px on the longest side and re-encode as JPEG BEFORE upload.
// The full-size original is never uploaded; the server rejects 2049 px and more.
//
// HEIC/HEIF: decoded natively when the browser can (Safari). There is no WASM decoder yet (PV-1 is
// open), so other browsers get a clear message instead.

export const MAX_INPUT_BYTES = 10 * 1024 * 1024
export const MAX_OUTPUT_BYTES = 10 * 1024 * 1024
export const MAX_DIMENSION = 2048
export const JPEG_QUALITY = 0.9
const FALLBACK_JPEG_QUALITY = 0.75

export const HEIC_UNSUPPORTED_MESSAGE =
  "This browser can't read HEIC photos yet. Please choose a JPEG, PNG or WebP photo."
export const UNSUPPORTED_TYPE_MESSAGE = 'This file type is not supported. Please choose a JPEG, PNG or WebP photo.'
export const TOO_LARGE_INPUT_MESSAGE = 'This photo is larger than 10 MB. Please choose a smaller photo.'
export const UNREADABLE_MESSAGE = "This photo couldn't be read. Please choose another photo."
export const TOO_LARGE_OUTPUT_MESSAGE = 'This photo is still too large after resizing. Please choose another photo.'

const PLAIN_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])
const HEIC_TYPES = new Set(['image/heic', 'image/heif', 'image/heic-sequence', 'image/heif-sequence'])

export class PrepareImageError extends Error {
  readonly code: 'unsupported_type' | 'heic_unsupported' | 'too_large' | 'unreadable'
  constructor(code: PrepareImageError['code'], message: string) {
    super(message)
    this.name = 'PrepareImageError'
    this.code = code
  }
}

export interface PreparedImage {
  blob: Blob
  contentType: 'image/jpeg'
  width: number
  height: number
}

/** Pixels the decoder produced, already rotated upright. `close` frees the bitmap when there is one. */
export interface DecodedImage {
  width: number
  height: number
  /** What the browser draws from (ImageBitmap or <img>); unused by fakes. */
  source?: CanvasImageSource
  close(): void
}

/** The browser-dependent steps, injectable so tests do not need a canvas. */
export interface PrepareDeps {
  decode(file: Blob): Promise<DecodedImage>
  /** Draws the image at width x height on a white background and encodes it as JPEG. Null when encoding failed. */
  encodeJpeg(image: DecodedImage, width: number, height: number, quality: number): Promise<Blob | null>
}

/** Target size: longest side at most `max`, aspect ratio kept, never upscaled, at least 1 px. */
export function computeTargetSize(width: number, height: number, max: number = MAX_DIMENSION): { width: number; height: number } {
  const longest = Math.max(width, height)
  if (!(longest > max)) return { width, height }
  const scale = max / longest
  return {
    width: Math.min(max, Math.max(1, Math.round(width * scale))),
    height: Math.min(max, Math.max(1, Math.round(height * scale))),
  }
}

export function isHeicFile(file: { type: string; name: string }): boolean {
  const type = file.type.toLowerCase()
  if (HEIC_TYPES.has(type)) return true
  return type === '' && /\.(heic|heif)$/i.test(file.name)
}

function isPlainFile(file: { type: string }): boolean {
  return PLAIN_TYPES.has(file.type.toLowerCase())
}

// --- Browser implementation --------------------------------------------------------------------

async function decodeWithBitmap(file: Blob): Promise<DecodedImage> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  return { width: bitmap.width, height: bitmap.height, source: bitmap, close: () => bitmap.close() }
}

async function decodeWithImageElement(file: Blob): Promise<DecodedImage> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode() // browsers apply the EXIF orientation to <img> by default
    if (!img.naturalWidth || !img.naturalHeight) throw new Error('empty image')
    return { width: img.naturalWidth, height: img.naturalHeight, source: img, close: () => URL.revokeObjectURL(url) }
  } catch (error) {
    URL.revokeObjectURL(url)
    throw error
  }
}

async function browserDecode(file: Blob): Promise<DecodedImage> {
  if (typeof createImageBitmap === 'function') {
    try {
      return await decodeWithBitmap(file)
    } catch {
      // fall through to the <img> path
    }
  }
  return decodeWithImageElement(file)
}

async function browserEncodeJpeg(image: DecodedImage, width: number, height: number, quality: number): Promise<Blob | null> {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.fillStyle = '#ffffff' // JPEG has no alpha: transparent PNG areas become white, not black
  ctx.fillRect(0, 0, width, height)
  ctx.imageSmoothingQuality = 'high'
  if (!image.source) return null
  ctx.drawImage(image.source, 0, 0, width, height)
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/jpeg', quality))
}

export const browserDeps: PrepareDeps = { decode: browserDecode, encodeJpeg: browserEncodeJpeg }

// --- Public entry point ------------------------------------------------------------------------

/**
 * Validates, decodes, downsizes and re-encodes one photo. Rejects with a `PrepareImageError` whose
 * message is safe to show to the user.
 */
export async function prepareImage(file: File, deps: PrepareDeps = browserDeps): Promise<PreparedImage> {
  const heic = isHeicFile(file)
  if (!heic && !isPlainFile(file)) throw new PrepareImageError('unsupported_type', UNSUPPORTED_TYPE_MESSAGE)
  if (file.size > MAX_INPUT_BYTES) throw new PrepareImageError('too_large', TOO_LARGE_INPUT_MESSAGE)
  if (file.size === 0) throw new PrepareImageError('unreadable', UNREADABLE_MESSAGE)

  let decoded: DecodedImage
  try {
    decoded = await deps.decode(file)
  } catch {
    throw heic
      ? new PrepareImageError('heic_unsupported', HEIC_UNSUPPORTED_MESSAGE)
      : new PrepareImageError('unreadable', UNREADABLE_MESSAGE)
  }
  try {
    if (!(decoded.width > 0) || !(decoded.height > 0)) throw new PrepareImageError('unreadable', UNREADABLE_MESSAGE)
    const { width, height } = computeTargetSize(decoded.width, decoded.height)
    let blob = await deps.encodeJpeg(decoded, width, height, JPEG_QUALITY)
    if (blob && blob.size > MAX_OUTPUT_BYTES) blob = await deps.encodeJpeg(decoded, width, height, FALLBACK_JPEG_QUALITY)
    if (!blob || blob.size === 0) throw new PrepareImageError('unreadable', UNREADABLE_MESSAGE)
    if (blob.size > MAX_OUTPUT_BYTES) throw new PrepareImageError('too_large', TOO_LARGE_OUTPUT_MESSAGE)
    return { blob, contentType: 'image/jpeg', width, height }
  } catch (error) {
    if (error instanceof PrepareImageError) throw error
    throw new PrepareImageError('unreadable', UNREADABLE_MESSAGE)
  } finally {
    decoded.close()
  }
}
