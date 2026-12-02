/**
 * Static pin thumbnails for list rows. Three.js is loaded lazily and ONE offscreen WebGL renderer
 * (one context) is shared by all rows: created on the first request, reused, and disposed when the
 * last consumer is gone or the queue has been idle for IDLE_MS. Images are cached by design (many
 * spots share one) as object URLs and rendered strictly one at a time. The cache is cleared on sign-out.
 */
import type { PinDesign } from '../../pin-design/types'
import type { PinSnapshotRenderer } from '../renderer/PinSnapshot'

/** CSS px of one thumbnail (the image is rendered at up to 2x). */
export const THUMB_PX = 36
export const IDLE_MS = 2000

const cache = new Map<string, string>()
const inflight = new Map<string, Promise<string | null>>()
let renderer: PinSnapshotRenderer | null = null
let chain: Promise<unknown> = Promise.resolve()
let pending = 0
let consumers = 0
let epoch = 0
let idleTimer: ReturnType<typeof setTimeout> | undefined

export function designKey(design: PinDesign): string {
  return JSON.stringify(design)
}

export function cachedPinThumbnail(design: PinDesign): string | null {
  return cache.get(designKey(design)) ?? null
}

function disposeRenderer(): void {
  clearTimeout(idleTimer)
  renderer?.dispose()
  renderer = null
}

function settle(): void {
  pending--
  if (pending > 0) return
  if (consumers === 0) disposeRenderer()
  else {
    clearTimeout(idleTimer)
    idleTimer = setTimeout(() => { if (pending === 0) disposeRenderer() }, IDLE_MS)
  }
}

/** Marks a consumer (a mounted row). When the last one is released the shared renderer is disposed. */
export function acquirePinThumbnails(): () => void {
  consumers++
  clearTimeout(idleTimer)
  let released = false
  return () => {
    if (released) return
    released = true
    consumers--
    if (consumers === 0 && pending === 0) disposeRenderer()
  }
}

export function requestPinThumbnail(design: PinDesign): Promise<string | null> {
  const key = designKey(design)
  const hit = cache.get(key)
  if (hit) return Promise.resolve(hit)
  const running = inflight.get(key)
  if (running) return running
  const myEpoch = epoch
  pending++
  clearTimeout(idleTimer)
  const job = chain.then(async () => {
    if (consumers === 0 || myEpoch !== epoch) return null
    try {
      if (!renderer) {
        const { createPinSnapshotRenderer } = await import('../renderer/PinRenderer')
        renderer = createPinSnapshotRenderer()
      }
      const url = await renderer.renderPinImage(design, THUMB_PX)
      if (myEpoch !== epoch) { URL.revokeObjectURL(url); return null }
      cache.set(key, url)
      return url
    } catch (error) {
      console.error('Pin thumbnail unavailable:', error)
      return null
    }
  }).finally(() => {
    if (inflight.get(key) === job) inflight.delete(key)
    settle()
  })
  chain = job
  inflight.set(key, job)
  return job
}

/** Drops every cached image (sign-out) and disposes the renderer if nothing is queued. */
export function clearPinThumbnails(): void {
  epoch++
  for (const url of cache.values()) URL.revokeObjectURL(url)
  cache.clear()
  inflight.clear()
  if (pending === 0) disposeRenderer()
}

/** Test helper: full reset. */
export function resetPinThumbnailsForTests(): void {
  clearPinThumbnails()
  disposeRenderer()
  consumers = 0
  pending = 0
  chain = Promise.resolve()
}
