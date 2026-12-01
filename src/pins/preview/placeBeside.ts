export interface Box { left: number; top: number; right: number; bottom: number }

/**
 * Position a floating card next to an anchor row inside the viewport. Prefers the right side, flips to the
 * left when it does not fit (or when the left has more room), aligns to the row top and moves up when the
 * bottom would overflow, then clamps to the viewport edge.
 */
export function placeBeside(anchor: Box, card: { width: number; height: number }, view: { width: number; height: number }, gap = 8, edge = 8) {
  const spaceRight = view.width - edge - (anchor.right + gap)
  const spaceLeft = anchor.left - gap - edge
  const right = spaceRight >= card.width || (spaceLeft < card.width && spaceRight >= spaceLeft)
  const rawLeft = right ? anchor.right + gap : anchor.left - gap - card.width
  const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(n, Math.max(lo, hi)))
  const left = clamp(rawLeft, edge, view.width - edge - card.width)
  let top = anchor.top
  if (top + card.height > view.height - edge) top = anchor.bottom - card.height
  top = clamp(top, edge, view.height - edge - card.height)
  return { left, top, side: right ? 'right' as const : 'left' as const }
}
