import * as THREE from 'three'
import { afterEach, describe, expect, it } from 'vitest'
import { PALETTE_V1 } from '../../pin-design/palettes/v1'
import { SHAPE_KINDS, type ShapeKind } from '../../pin-design/types'
import { MAX_GEOMETRIES, disposeGeometryCache, geometryCacheSize, getShapeGeometry } from './geometryCache'
import { MAX_MATERIALS, disposeMaterialCache, getPinMaterial, materialCacheSize } from './materialCache'

afterEach(() => {
  disposeGeometryCache()
  disposeMaterialCache()
})

describe('geometry cache', () => {
  it('holds at most 9 geometries, one per kind, returning the same instance', () => {
    expect(MAX_GEOMETRIES).toBe(9)
    for (const kind of SHAPE_KINDS) expect(getShapeGeometry(kind)).toBe(getShapeGeometry(kind))
    expect(geometryCacheSize()).toBe(9)
    expect(new Set(SHAPE_KINDS.map((k) => getShapeGeometry(k))).size).toBe(9)
  })

  it('rejects unknown kinds without growing', () => {
    expect(() => getShapeGeometry('star' as ShapeKind)).toThrow(RangeError)
    expect(geometryCacheSize()).toBe(0)
  })
})

describe('material cache', () => {
  it('holds at most 48 materials, one per palette index, returning the same instance', () => {
    expect(MAX_MATERIALS).toBe(48)
    for (let i = 0; i < 48; i++) expect(getPinMaterial(i)).toBe(getPinMaterial(i))
    expect(materialCacheSize()).toBe(48)
  })

  it('rejects indexes outside 0 to 47 and non-integers without growing', () => {
    for (const bad of [-1, 48, 1.5, Number.NaN]) expect(() => getPinMaterial(bad)).toThrow(RangeError)
    expect(materialCacheSize()).toBe(0)
  })

  it('converts the sRGB palette hex to the linear working space', () => {
    const expected = new THREE.Color().setStyle(PALETTE_V1[9], THREE.SRGBColorSpace)
    expect(getPinMaterial(9).color.equals(expected)).toBe(true)
    // Linear red channel of #DC2626 (0xDC = 220/255 sRGB) is well below its raw 0.86.
    expect(getPinMaterial(9).color.r).toBeCloseTo(0.716, 2)
  })
})
