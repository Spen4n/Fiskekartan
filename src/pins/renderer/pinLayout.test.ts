import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { validDesignArb } from '../../pin-design/arbitraries'
import { FLOTET_V1 } from '../../pin-design/defaults'
import type { PinDesign } from '../../pin-design/types'
import { GAP_UNIT, SHAPE_BOXES, SIZE_SCALE, computePinLayout, rotatedBox } from './pinLayout'

const EPS = 1e-9

describe('computePinLayout', () => {
  // Feature: accounts-and-pins, Property 4: Pin layout stacks shapes on the common axis
  // **Validates: Requirements 7.5, 7.6**
  it('Property 4: stacks shapes bottom-up on the common Y axis for any valid design', () => {
    fc.assert(
      fc.property(validDesignArb, (design) => {
        const layout = computePinLayout(design)
        expect(layout.shapes).toHaveLength(design.shapes.length)
        layout.shapes.forEach((p, i) => {
          const s = design.shapes[i]
          expect(p.shape).toBe(s.shape)
          // Centre of the bounding box on x = 0 and z = 0.
          expect(Math.abs((p.box.min.x + p.box.max.x) / 2)).toBeLessThan(EPS)
          expect(Math.abs((p.box.min.z + p.box.max.z) / 2)).toBeLessThan(EPS)
          // Height comes from the box after rotation.
          const rotated = rotatedBox(SHAPE_BOXES[s.shape], SIZE_SCALE[s.size], s.rotX, s.rotY)
          expect(p.box.max.y - p.box.min.y).toBeCloseTo(rotated.max.y - rotated.min.y, 9)
          if (i === 0) {
            expect(Math.abs(p.box.min.y)).toBeLessThan(EPS)
          } else {
            const prev = layout.shapes[i - 1]
            const gap = design.shapes[i - 1].gapAbove * GAP_UNIT
            expect(p.box.min.y).toBeGreaterThanOrEqual(prev.box.max.y + gap - EPS)
            expect(Math.abs(p.box.min.y - (prev.box.max.y + gap))).toBeLessThan(EPS)
          }
        })
        expect(Math.abs(layout.height - layout.shapes[layout.shapes.length - 1].box.max.y)).toBeLessThan(EPS)
      }),
      { numRuns: 200 },
    )
  })

  it('lays out Flötet with the inverted cone at the base and no gaps', () => {
    const layout = computePinLayout(FLOTET_V1)
    expect(layout.shapes.map((s) => s.shape)).toEqual(['cone', 'sphere', 'cylinder'])
    const [cone, sphere, cylinder] = layout.shapes
    expect(cone.box.min.y).toBeCloseTo(0, 9)
    expect(cone.box.max.y).toBeCloseTo(0.85, 9) // cone height 1 at scale 0.85, flipped by rotX 180
    expect(sphere.box.min.y).toBeCloseTo(cone.box.max.y, 9)
    expect(cylinder.box.min.y).toBeCloseTo(sphere.box.max.y, 9)
    expect(layout.height).toBeCloseTo(0.85 + 0.85 + 0.6, 9)
  })

  it('ignores the gap above the last shape', () => {
    const base = FLOTET_V1.shapes[0]
    const withGap = (gap: 0 | 1 | 2): PinDesign => ({ ...FLOTET_V1, shapes: [{ ...base, gapAbove: gap }] })
    expect(computePinLayout(withGap(2)).height).toBeCloseTo(computePinLayout(withGap(0)).height, 9)
  })

  it('uses the box after rotation: a torus turned 90 degrees about X is as tall as it was deep', () => {
    const torus = { shape: 'torus', color: 0, size: 'L', rotX: 90, rotY: 0, gapAbove: 0 } as const
    const flat = computePinLayout({ ...FLOTET_V1, shapes: [torus] })
    const upright = computePinLayout({ ...FLOTET_V1, shapes: [{ ...torus, rotX: 0 }] })
    expect(flat.height).toBeCloseTo(0.28 * 1.1, 9)
    expect(upright.height).toBeCloseTo(1.0 * 1.1, 9)
  })
})
