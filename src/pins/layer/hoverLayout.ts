import type { PinHit } from '../renderer/PinRenderer'

/** Preferred card width in px: three species columns with a readable illustration each. */
const HOVER_WIDTH = 336
/** Pick a rectangle inside the map that clears the marker, including its count badge.
 * Measuring a narrower side placement matters in short landscape viewports. */
export function positionHoverCard(card: HTMLElement, container: HTMLElement, hit: PinHit, cluster: boolean) {
  const edge = 8
  const gap = 9
  const w = container.clientWidth, h = container.clientHeight
  const minY = hit.y - Math.max(hit.height, cluster ? 46 : 0)
  const maxY = hit.y + (hit.below ?? 3)
  const preferredWidth = Math.min(HOVER_WIDTH, w - edge * 2)
  card.style.visibility = 'hidden'
  if (preferredWidth < 1 || hit.x < 0 || hit.x > w || maxY < 0 || minY > h) return
  const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(n, hi))
  function place(left: number, top: number) {
    card.style.left = left + 'px'
    card.style.top = top + 'px'
    card.style.visibility = 'visible'
  }
  card.style.width = preferredWidth + 'px'
  const height = card.offsetHeight
  const left = clamp(hit.x - preferredWidth / 2, edge, w - edge - preferredWidth)
  if (minY - gap - height >= edge) {
    place(left, minY - gap - height)
  } else if (maxY + gap + height <= h - edge) {
    place(left, maxY + gap)
  } else {
    // Reserve the count pill to the right as well as the 3D model itself.
    const leftEdge = hit.x - (hit.halfWidth ?? 24) - gap
    const rightEdge = hit.x + Math.max(hit.halfWidth ?? 24, cluster ? 60 : 0) + gap
    const right = w - edge - rightEdge >= leftEdge - edge
    const width = Math.min(preferredWidth, right ? w - edge - rightEdge : leftEdge - edge)
    if (width < 112) return
    card.style.width = width + 'px'
    const sideHeight = card.offsetHeight
    if (sideHeight > h - 2 * edge) return
    place(right ? rightEdge : leftEdge - width, clamp((minY + maxY - sideHeight) / 2, edge, h - edge - sideHeight))
  }
}
