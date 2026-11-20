// Thin wrappers over the Fullscreen API with the older webkit names as a fallback (older iPad/Safari).
// The target is always document.documentElement, so the whole app stays fullscreen across views.

type FsDocument = Document & {
  webkitFullscreenEnabled?: boolean
  webkitFullscreenElement?: Element | null
  webkitExitFullscreen?: () => Promise<void> | void
}
type FsElement = HTMLElement & { webkitRequestFullscreen?: (options?: FullscreenOptions) => Promise<void> | void }

/** The element currently shown fullscreen, if any. */
export function fullscreenElement(): Element | null {
  const doc = document as FsDocument
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null
}

/** True while any element is fullscreen. Also used by modals: browsers use Escape to leave fullscreen. */
export function isFullscreenActive(): boolean {
  return fullscreenElement() !== null
}

/** True when the browser allows fullscreen and the root element can request it. */
export function isFullscreenSupported(): boolean {
  if (typeof document === 'undefined') return false
  const doc = document as FsDocument
  if (!(doc.fullscreenEnabled || doc.webkitFullscreenEnabled)) return false
  const el = document.documentElement as FsElement
  return typeof el.requestFullscreen === 'function' || typeof el.webkitRequestFullscreen === 'function'
}

/** Requests fullscreen for the whole app. Must be called from a user gesture. Rejects when refused. */
export async function requestAppFullscreen(): Promise<void> {
  const el = document.documentElement as FsElement
  if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' })
  else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen({ navigationUI: 'hide' })
  else throw new Error('Fullscreen is not supported')
}

/** Leaves fullscreen. Does nothing when not fullscreen. */
export async function exitAppFullscreen(): Promise<void> {
  if (!isFullscreenActive()) return
  const doc = document as FsDocument
  if (doc.exitFullscreen) await doc.exitFullscreen()
  else await doc.webkitExitFullscreen?.()
}
