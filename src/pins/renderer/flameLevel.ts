// Flame level from popularity (design.md, Property 30; Requirements 26.2 and 26.3).
// Pure mapping only. Flames are not drawn anywhere yet.

export const FLAME_LEVEL = { None: 0, SmallOrange: 1, StrongOrange: 2, Blue: 3 } as const
export type FlameLevel = (typeof FLAME_LEVEL)[keyof typeof FLAME_LEVEL]

/** 0 to 4 none, 5 to 24 small orange, 25 to 99 stronger orange, 100 or more blue. NaN and negative values count as none. */
export function flameLevel(popularity: number): FlameLevel {
  if (!(popularity >= 5)) return FLAME_LEVEL.None
  if (popularity < 25) return FLAME_LEVEL.SmallOrange
  if (popularity < 100) return FLAME_LEVEL.StrongOrange
  return FLAME_LEVEL.Blue
}
