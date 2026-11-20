// Shared 3D pin model. Layout comes from the pure computePinLayout (pinLayout.ts), geometries from
// the shared geometry cache (at most 9) and materials from the shared material cache (at most 48),
// so no pin allocates its own geometry or material. Map pins and the Pin Creator preview use the same code.
// The padlock of private pins is not part of the model: the map renderer draws it as a 2D sprite.
import * as THREE from 'three'
import type { PinDesign } from '../../pin-design/types'
import { getShapeGeometry } from './geometryCache'
import { getPinMaterial } from './materialCache'
import { computePinLayout } from './pinLayout'

export interface BuildPinOptions {
  /** Flame level 0 to 3 (placeholder look). Optional, defaults to none; flames are not wired up yet. */
  flame?: number
}

/** Builds one pin: shapes stacked bottom-up on the Y axis, base at y = 0 (see computePinLayout). */
export function buildPin(design: PinDesign, opts: BuildPinOptions = {}): THREE.Group {
  const flame = opts.flame ?? 0
  const layout = computePinLayout(design)
  const group = new THREE.Group()
  design.shapes.forEach((s, i) => {
    const p = layout.shapes[i]
    const mesh = new THREE.Mesh(getShapeGeometry(s.shape), getPinMaterial(s.color))
    mesh.scale.setScalar(p.scale)
    mesh.rotation.set(p.rotation.x, p.rotation.y, p.rotation.z)
    mesh.position.set(p.position.x, p.position.y, p.position.z)
    group.add(mesh)
  })
  const top = layout.height
  if (flame > 0) {
    const f = new THREE.Mesh(getShapeGeometry('cone'), getPinMaterial(flame === 3 ? 37 : 13))
    f.scale.set(0.35, 0.3 + flame * 0.15, 0.35)
    f.position.set(0, top + 0.35, 0)
    group.add(f)
  }
  group.userData.height = top
  return group
}

export type LightVariant = 'map' | 'preview'

/**
 * Soft three-point lighting for the dark aquatic look: a cool sky hemisphere fill, a warm key light
 * and a cyan rim light from the right back that outlines the silhouette against the dark water.
 *
 * 'preview' (Pin Creator) is the original lighting and must not change.
 * 'map' has a more frontal key light so the tilted top faces read, and a lighter hemisphere ground
 * colour so undersides are about half as dark (see pinModel.test.ts for the numbers). The sky colour,
 * key and rim are unchanged, so top faces and whites keep their brightness.
 */
export function addLights(scene: THREE.Scene, variant: LightVariant = 'preview'): void {
  const map = variant === 'map'
  scene.add(new THREE.HemisphereLight(0xdbe9ff, map ? 0xb4c8d4 : 0x1d3b47, 1.5))
  const key = new THREE.DirectionalLight(0xfff1dc, 2.0)
  if (map) key.position.set(-0.4, 1.3, 1.2)
  else key.position.set(-0.5, 0.9, 1)
  scene.add(key)
  const rim = new THREE.DirectionalLight(0x6fd3ff, 1.4)
  rim.position.set(1, 0.4, -0.6)
  scene.add(rim)
}
