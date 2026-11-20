import type * as THREE from 'three'
import { SHAPE_KINDS, type ShapeKind } from '../../pin-design/types'
import { buildShapeGeometry } from './shapeGeometry'

/** Hard limit: one shared geometry per shape kind. */
export const MAX_GEOMETRIES = SHAPE_KINDS.length

const cache = new Map<ShapeKind, THREE.BufferGeometry>()

/** The shared geometry of a shape kind (built on first use, at most 9 exist). Callers must not dispose it. */
export function getShapeGeometry(kind: ShapeKind): THREE.BufferGeometry {
  let g = cache.get(kind)
  if (!g) {
    if (!(SHAPE_KINDS as readonly string[]).includes(kind)) throw new RangeError(`Unknown shape kind: ${String(kind)}`)
    g = buildShapeGeometry(kind)
    cache.set(kind, g)
  }
  return g
}

export function geometryCacheSize(): number {
  return cache.size
}

/** Frees the GPU buffers and empties the cache (tests and full teardown only). */
export function disposeGeometryCache(): void {
  for (const g of cache.values()) g.dispose()
  cache.clear()
}
