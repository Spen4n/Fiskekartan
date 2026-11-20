import * as THREE from 'three'
import { PALETTE_V1 } from '../../pin-design/palettes/v1'

/** Hard limit: one shared material per palette index. */
export const MAX_MATERIALS = PALETTE_V1.length

const cache = new Map<number, THREE.MeshPhysicalMaterial>()

/** Glossy "game piece" look: soft base roughness plus a thin clear coat. */
function createMaterial(index: number): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    // Palette hex values are sRGB; setStyle converts them to the linear working space.
    color: new THREE.Color().setStyle(PALETTE_V1[index], THREE.SRGBColorSpace),
    roughness: 0.42,
    metalness: 0,
    clearcoat: 0.55,
    clearcoatRoughness: 0.25,
  })
}

/** The shared material of a palette index 0 to 47. Callers must not dispose it. */
export function getPinMaterial(index: number): THREE.MeshPhysicalMaterial {
  let m = cache.get(index)
  if (!m) {
    if (!Number.isInteger(index) || index < 0 || index >= MAX_MATERIALS) {
      throw new RangeError(`Palette colour index out of range: ${String(index)}`)
    }
    m = createMaterial(index)
    cache.set(index, m)
  }
  return m
}

export function materialCacheSize(): number {
  return cache.size
}

/** Frees the materials and empties the cache (tests and full teardown only). */
export function disposeMaterialCache(): void {
  for (const m of cache.values()) m.dispose()
  cache.clear()
}
