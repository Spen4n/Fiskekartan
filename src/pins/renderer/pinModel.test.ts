import fc from 'fast-check'
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { validDesignArb } from '../../pin-design/arbitraries'
import { FLOTET_V1 } from '../../pin-design/defaults'
import { SHAPE_KINDS } from '../../pin-design/types'
import { geometryCacheSize, getShapeGeometry } from './geometryCache'
import { MAX_MATERIALS, materialCacheSize } from './materialCache'
import { computePinLayout } from './pinLayout'
import { addLights, buildPin } from './pinModel'
import { triangleCount } from './shapeGeometry'

describe('pinModel', () => {
  it('shares geometries and materials between pins', () => {
    const a = buildPin(FLOTET_V1)
    const b = buildPin(FLOTET_V1)
    expect(a.children).toHaveLength(3)
    expect(a.getObjectByName('padlock')).toBeUndefined()
    const shared = new Set<unknown>(SHAPE_KINDS.map((k) => getShapeGeometry(k)))
    const used = new Set<unknown>()
    for (const group of [a, b]) group.traverse((o) => 'geometry' in o && used.add(o.geometry))
    expect([...used].every((g) => shared.has(g))).toBe(true)
    expect(geometryCacheSize()).toBeLessThanOrEqual(9)
    expect(materialCacheSize()).toBeLessThanOrEqual(MAX_MATERIALS)
  })

  it('draws no flame by default', () => {
    const pin = buildPin(FLOTET_V1)
    expect(pin.children).toHaveLength(FLOTET_V1.shapes.length)
  })

  it('places the meshes where computePinLayout says (agreement with the real three.js geometry boxes)', () => {
    fc.assert(
      fc.property(validDesignArb, (design) => {
        const layout = computePinLayout(design)
        const pin = buildPin(design)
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

  it('keeps any pin under 3000 triangles', () => {
    const count = (pin: THREE.Object3D): number => {
      let tris = 0
      pin.traverse((o) => {
        if (o instanceof THREE.Mesh) tris += triangleCount(o.geometry)
      })
      return tris
    }
    fc.assert(
      fc.property(validDesignArb, (design) => {
        expect(count(buildPin(design))).toBeLessThan(3000)
      }),
      { numRuns: 50 },
    )
  })
})

describe('addLights', () => {
  const lum = (c: THREE.Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b

  /**
   * Simple Lambert estimate of the light a face receives (before albedo and the 1/PI of the
   * diffuse BRDF, which cancel in ratios): hemisphere by normal direction plus directional lights.
   */
  function irradiance(variant: 'map' | 'preview', normalY: number, normal: THREE.Vector3): number {
    const scene = new THREE.Scene()
    addLights(scene, variant)
    let sum = 0
    for (const light of scene.children) {
      if (light instanceof THREE.HemisphereLight) {
        const w = 0.5 + 0.5 * normalY
        sum += light.intensity * (lum(light.color) * w + lum(light.groundColor) * (1 - w))
      } else if (light instanceof THREE.DirectionalLight) {
        const dir = light.position.clone().normalize()
        sum += light.intensity * lum(light.color) * Math.max(0, normal.dot(dir))
      }
    }
    return sum
  }

  const UP = new THREE.Vector3(0, 1, 0)
  const DOWN = new THREE.Vector3(0, -1, 0)
  /** Displayed (sRGB-ish, gamma 2.2) value of a surface with the given linear albedo. */
  const shown = (albedo: number, e: number) => Math.min(1, (albedo * e) / Math.PI) ** (1 / 2.2)

  it('map lighting roughly halves the perceived darkening of undersides; preview lighting is unchanged', () => {
    const darkening = (variant: 'map' | 'preview', albedo: number) =>
      1 - shown(albedo, irradiance(variant, -1, DOWN)) / shown(albedo, irradiance(variant, 1, UP))
    // Mid-grey (sRGB 0.5, linear 0.214) and near-black (#18181B, linear 0.009).
    for (const albedo of [0.214, 0.009]) {
      const before = darkening('preview', albedo)
      const after = darkening('map', albedo)
      expect(before).toBeGreaterThan(0.75)
      expect(after).toBeLessThan(before * 0.6)
      expect(after).toBeGreaterThan(before * 0.3) // still shaded: the pin keeps its 3D modelling
    }
  })

  it('keeps black black and whites un-clipped on top faces under map lighting', () => {
    const top = irradiance('map', 1, UP)
    expect((0.0091 * top) / Math.PI).toBeLessThan(0.1) // #18181B
    expect((0.003 * top) / Math.PI).toBeLessThan(0.1) // #0A0A0A
    expect((0.9 * top) / Math.PI).toBeLessThanOrEqual(1) // near-white
  })

  it('preview lighting keeps the original values', () => {
    const scene = new THREE.Scene()
    addLights(scene, 'preview')
    const hemi = scene.children.find((c) => c instanceof THREE.HemisphereLight) as THREE.HemisphereLight
    expect(hemi.groundColor.getHex()).toBe(new THREE.Color(0x1d3b47).getHex())
    const key = scene.children.find((c) => c instanceof THREE.DirectionalLight) as THREE.DirectionalLight
    expect(key.position.toArray()).toEqual([-0.5, 0.9, 1])
    expect(key.intensity).toBe(2.0)
  })
})
