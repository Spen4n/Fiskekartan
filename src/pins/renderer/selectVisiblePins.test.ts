import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { MAX_VISIBLE_PINS, selectVisiblePins, type ProjectedPin } from './selectVisiblePins'

const pin = (id: string, x: number, y: number): ProjectedPin => ({ id, x, y })

describe('selectVisiblePins', () => {
  it('excludes pins outside the viewport plus margin', () => {
    const result = selectVisiblePins([pin('in', 100, 100), pin('far-left', -500, 100), pin('below', 100, 900)], 800, 600)
    expect(result.map((p) => p.id)).toEqual(['in'])
  })

  it('keeps a pin just outside the edge (inside the margin)', () => {
    expect(selectVisiblePins([pin('edge', -40, 300)], 800, 600)).toHaveLength(1)
  })

  it('keeps the 20 nearest to the centre and breaks ties by id', () => {
    const pins: ProjectedPin[] = []
    for (let i = 0; i < 25; i++) pins.push(pin(`p${String(i).padStart(2, '0')}`, 400 + i, 300))
    // Two pins at exactly the same distance from the centre (left and right of it).
    pins.push(pin('left', 400 - 5, 300), pin('right', 400 + 5, 300))
    const ids = selectVisiblePins(pins, 800, 600).map((p) => p.id)
    expect(ids).toHaveLength(MAX_VISIBLE_PINS)
    expect(ids).toContain('p00')
    expect(ids).not.toContain('p24')
    // p05 (x=405), 'left' (395) and 'right' (405) are equally far: all of them rank by id.
    expect(ids.indexOf('left')).toBeLessThan(ids.indexOf('p05'))
    expect(ids.indexOf('p05')).toBeLessThan(ids.indexOf('right'))
  })

  it('property: never more than 20, always inside the margin, independent of input order', () => {
    const arbPin = fc.record({
      id: fc.uuid(),
      x: fc.integer({ min: -2000, max: 3000 }),
      y: fc.integer({ min: -2000, max: 3000 }),
    })
    fc.assert(
      fc.property(fc.uniqueArray(arbPin, { selector: (p) => p.id, maxLength: 80 }), (pins) => {
        const a = selectVisiblePins(pins, 800, 600)
        const b = selectVisiblePins([...pins].reverse(), 800, 600)
        expect(a.length).toBeLessThanOrEqual(MAX_VISIBLE_PINS)
        expect(a.every((p) => p.x >= -80 && p.x <= 880 && p.y >= -80 && p.y <= 680)).toBe(true)
        expect(b.map((p) => p.id)).toEqual(a.map((p) => p.id))
      }),
      { numRuns: 100 },
    )
  })
})
