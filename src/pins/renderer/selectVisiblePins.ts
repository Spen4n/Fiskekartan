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

/** Screen culling only. The server has already chosen the representative of every
 * zone. Stable ids make the defensive cap deterministic for an oversized input. */
export function selectVisiblePins(
  pins: readonly ProjectedPin[],
  width: number,
  height: number,
  max: number = MAX_VISIBLE_PINS,
  margin: number = VIEWPORT_MARGIN_PX,
): ProjectedPin[] {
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
    .sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
    .slice(0, max)
}
