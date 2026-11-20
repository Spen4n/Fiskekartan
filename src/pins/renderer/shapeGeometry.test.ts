import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { FLOTET_V1 } from '../../pin-design/defaults'
import { SHAPE_KINDS } from '../../pin-design/types'
import { SHAPE_BOXES } from './pinLayout'
import { buildShapeGeometry, triangleCount } from './shapeGeometry'

/** Sum of signed tetrahedron volumes: positive for a closed mesh with outward-facing triangles. */
function signedVolume(g: THREE.BufferGeometry): number {
  const pos = g.getAttribute('position')
  const index = g.index
  const n = index ? index.count : pos.count
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  let volume = 0
  for (let i = 0; i < n; i += 3) {
    a.fromBufferAttribute(pos, index ? index.getX(i) : i)
    b.fromBufferAttribute(pos, index ? index.getX(i + 1) : i + 1)
    c.fromBufferAttribute(pos, index ? index.getX(i + 2) : i + 2)
    volume += a.dot(b.clone().cross(c)) / 6
  }
  return volume
}

describe('shape geometries', () => {
  it.each(SHAPE_KINDS)('%s: SHAPE_BOXES entry matches the real geometry bounding box', (kind) => {
    const g = buildShapeGeometry(kind)
    const box = new THREE.Box3().setFromBufferAttribute(g.getAttribute('position') as THREE.BufferAttribute)
    const table = SHAPE_BOXES[kind]
    for (const axis of ['x', 'y', 'z'] as const) {
      expect(box.min[axis]).toBeCloseTo(table.min[axis], 3)
      expect(box.max[axis]).toBeCloseTo(table.max[axis], 3)
    }
  })

  it.each(SHAPE_KINDS)('%s: closed mesh with outward-facing triangles, a unit-sized silhouette', (kind) => {
    const g = buildShapeGeometry(kind)
    expect(signedVolume(g)).toBeGreaterThan(0)
    const size = new THREE.Box3().setFromBufferAttribute(g.getAttribute('position') as THREE.BufferAttribute).getSize(new THREE.Vector3())
    expect(Math.max(size.x, size.y, size.z)).toBeGreaterThan(0.75)
    expect(Math.max(size.x, size.y, size.z)).toBeLessThan(1.25)
    expect(g.getAttribute('normal').count).toBe(g.getAttribute('position').count)
  })

  it('keeps every shape under 700 triangles and three heaviest shapes under 3000 together', () => {
    const counts = SHAPE_KINDS.map((k) => triangleCount(buildShapeGeometry(k)))
    expect(Math.max(...counts)).toBeLessThan(700)
    expect(counts.sort((a, b) => b - a).slice(0, 3).reduce((x, y) => x + y, 0)).toBeLessThan(3000)
    // Flötet is a light pin.
    const flotet = FLOTET_V1.shapes.reduce((sum, s) => sum + triangleCount(buildShapeGeometry(s.shape)), 0)
    expect(flotet).toBeLessThan(1200)
  })
})
