/** Design limit: at most 20 pins are drawn on the map (Requirement 27). */
export const MAX_VISIBLE_PINS = 20

/** Pins this far outside the viewport (px) still count as visible, because a pin extends upwards from its anchor. */
export const VIEWPORT_MARGIN_PX = 80

export interface ProjectedPin {
  id: string
  /** Screen position of the anchor, in CSS pixels from the container's top-left. */
  x: number
  y: number
}

/**
 * Selection rule: keep pins whose anchor is inside the viewport plus margin; if more than
 * `max` remain, keep the `max` nearest to the viewport centre in screen space, ties broken by
 * pin id (ascending). The result depends only on the current view, so it is deterministic.
 */
export function selectVisiblePins(
  pins: readonly ProjectedPin[],
  width: number,
  height: number,
  max: number = MAX_VISIBLE_PINS,
  margin: number = VIEWPORT_MARGIN_PX,
): ProjectedPin[] {
  const cx = width / 2
  const cy = height / 2
  return pins
    .filter(
      (p) =>
        Number.isFinite(p.x) &&
        Number.isFinite(p.y) &&
        p.x >= -margin &&
        p.x <= width + margin &&
        p.y >= -margin &&
        p.y <= height + margin,
    )
    .map((p) => ({ p, d: (p.x - cx) ** 2 + (p.y - cy) ** 2 }))
    .sort((a, b) => a.d - b.d || (a.p.id < b.p.id ? -1 : a.p.id > b.p.id ? 1 : 0))
    .slice(0, max)
    .map((e) => e.p)
}
