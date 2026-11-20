import { describe, expect, it } from 'vitest'
import { FLOTET_V1 } from '../../pin-design/defaults'
import { GEOMETRIES, buildPin, materialCount } from './pinModel'

describe('pinModel', () => {
  it('uses at most 9 shared geometries', () => {
    expect(Object.keys(GEOMETRIES).length).toBeLessThanOrEqual(9)
  })

  it('shares geometries and materials between pins, and adds a padlock only for private pins', () => {
    const open = buildPin(FLOTET_V1, { padlock: false })
    const locked = buildPin(FLOTET_V1, { padlock: true })
    expect(open.children).toHaveLength(3)
    expect(locked.children).toHaveLength(5)
    const geometries = new Set<unknown>()
    for (const group of [open, locked]) group.traverse((o) => 'geometry' in o && geometries.add(o.geometry))
    expect([...geometries].every((g) => Object.values(GEOMETRIES).includes(g as never))).toBe(true)
    expect(materialCount()).toBeLessThanOrEqual(48)
  })

  it('draws no flame by default', () => {
    const pin = buildPin(FLOTET_V1, { padlock: false })
    expect(pin.children).toHaveLength(FLOTET_V1.shapes.length)
  })
})
