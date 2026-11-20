import { describe, expect, it } from 'vitest'
import { FLAME_LEVEL, flameLevel } from './flameLevel'

describe('flameLevel', () => {
  it('maps the documented popularity ranges', () => {
    const cases: Array<[number, number]> = [
      [0, FLAME_LEVEL.None], [4, FLAME_LEVEL.None],
      [5, FLAME_LEVEL.SmallOrange], [24, FLAME_LEVEL.SmallOrange],
      [25, FLAME_LEVEL.StrongOrange], [99, FLAME_LEVEL.StrongOrange],
      [100, FLAME_LEVEL.Blue], [100000, FLAME_LEVEL.Blue],
    ]
    for (const [popularity, level] of cases) expect(flameLevel(popularity)).toBe(level)
  })

  it('treats negative and NaN as none', () => {
    expect(flameLevel(-3)).toBe(FLAME_LEVEL.None)
    expect(flameLevel(Number.NaN)).toBe(FLAME_LEVEL.None)
  })
})
