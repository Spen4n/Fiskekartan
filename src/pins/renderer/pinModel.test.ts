import fc from 'fast-check'
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { validDesignArb } from '../../pin-design/arbitraries'
import { FLOTET_V1 } from '../../pin-design/defaults'
import { SHAPE_KINDS } from '../../pin-design/types'
import { geometryCacheSize, getShapeGeometry } from './geometryCache'
import { MAX_MATERIALS, materialCacheSize } from './materialCache'
import { computePinLayout } from './pinLayout'
import { buildPin } from './pinModel'
import { triangleCount } from './shapeGeometry'

describe('pinModel', () => {
  it('shares geometries and materials between pins, and adds a padlock group only for private pins', () => {
    const open = buildPin(FLOTET_V1, { padlock: false })
    const locked = buildPin(FLOTET_V1, { padlock: true })
    expect(open.children).toHaveLength(3)
    expect(locked.children).toHaveLength(4)
    expect(locked.getObjectByName('padlock')).toBeDefined()
    const shared = new Set<unknown>(SHAPE_KINDS.map((k) => getShapeGeometry(k)))
    const used = new Set<unknown>()
    for (const group of [open, locked]) group.traverse((o) => 'geometry' in o && used.add(o.geometry))
    expect([...used].every((g) => shared.has(g))).toBe(true)
    expect(geometryCacheSize()).toBeLessThanOrEqual(9)
    expect(materialCacheSize()).toBeLessThanOrEqual(MAX_MATERIALS)
  })

  it('draws no flame by default', () => {
    const pin = buildPin(FLOTET_V1, { padlock: false })
    expect(pin.children).toHaveLength(FLOTET_V1.shapes.length)
  })

  it('places the meshes where computePinLayout says (agreement with the real three.js geometry boxes)', () => {
    fc.assert(
      fc.property(validDesignArb, (design) => {
        const layout = computePinLayout(design)
        const pin = buildPin(design, { padlock: false })
        pin.updateMatrixWorld(true)
        pin.children.forEach((child, i) => {
          const mesh = child as THREE.Mesh
          const world = mesh.geometry.boundingBox!.clone().applyMatrix4(mesh.matrixWorld)
          const box = layout.shapes[i].box
          for (const axis of ['x', 'y', 'z'] as const) {
            expect(world.min[axis]).toBeCloseTo(box.min[axis], 2)
            expect(world.max[axis]).toBeCloseTo(box.max[axis], 2)
          }
        })
        expect(pin.userData.height).toBe(layout.height)
      }),
      { numRuns: 50 },
    )
  })

  it('keeps any pin under 3000 triangles and the padlock under 1000', () => {
    const count = (pin: THREE.Object3D): number => {
      let tris = 0
      pin.traverse((o) => {
        if (o instanceof THREE.Mesh) tris += triangleCount(o.geometry)
      })
      return tris
    }
    fc.assert(
      fc.property(validDesignArb, (design) => {
        expect(count(buildPin(design, { padlock: false }))).toBeLessThan(3000)
      }),
      { numRuns: 50 },
    )
    const lock = buildPin(FLOTET_V1, { padlock: true }).getObjectByName('padlock')!
    expect(count(lock)).toBeLessThan(1000)
  })
})
