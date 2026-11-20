// Shared 3D pin model. Layout comes from the pure computePinLayout (pinLayout.ts), geometries from
// the shared geometry cache (at most 9) and materials from the shared material cache (at most 48),
// so no pin allocates its own geometry or material. Map pins and the Pin Creator preview use the same code.
import * as THREE from 'three'
import type { PinDesign } from '../../pin-design/types'
import { getShapeGeometry } from './geometryCache'
import { getPinMaterial } from './materialCache'
import { computePinLayout } from './pinLayout'

export interface BuildPinOptions {
  /** Padlock for private pins. */
  padlock: boolean
  /** Flame level 0 to 3 (placeholder look). Optional, defaults to none; flames are not wired up yet. */
  flame?: number
}

/** Palette indexes of the padlock parts: amber body, light grey shackle. */
const PADLOCK_BODY = 20
const PADLOCK_SHACKLE = 3

/**
 * Small padlock built from shared geometries only: a flattened rounded cube for the body and a torus
 * whose lower half sits hidden inside the body for the shackle (about 880 triangles in total).
 * Origin: bottom centre of the body, which is 0.36 wide, 0.28 high and 0.2 deep.
 */
function buildPadlock(): THREE.Group {
  const lock = new THREE.Group()
  lock.name = 'padlock'
  const body = new THREE.Mesh(getShapeGeometry('cube'), getPinMaterial(PADLOCK_BODY))
  body.scale.set(0.45, 0.35, 0.25)
  body.position.y = 0.14
  const shackle = new THREE.Mesh(getShapeGeometry('torus'), getPinMaterial(PADLOCK_SHACKLE))
  shackle.scale.setScalar(0.3)
  shackle.position.y = 0.28
  lock.add(body, shackle)
  return lock
}

/** Builds one pin: shapes stacked bottom-up on the Y axis, base at y = 0 (see computePinLayout). */
export function buildPin(design: PinDesign, opts: BuildPinOptions): THREE.Group {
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
  if (opts.padlock) {
    const lock = buildPadlock()
    lock.position.set(0.55, top, 0)
    group.add(lock)
  }
  if (flame > 0) {
    const f = new THREE.Mesh(getShapeGeometry('cone'), getPinMaterial(flame === 3 ? 37 : 13))
    f.scale.set(0.35, 0.3 + flame * 0.15, 0.35)
    f.position.set(0, top + 0.35, 0)
    group.add(f)
  }
  group.userData.height = top
  return group
}

/**
 * Soft three-point lighting for the dark aquatic map: a cool sky / deep-teal ground hemisphere fill,
 * a warm key light from the upper left front and a cyan rim light from the right back that outlines
 * the silhouette against the dark water.
 */
export function addLights(scene: THREE.Scene, keyFromFront = false): void {
  scene.add(new THREE.HemisphereLight(0xdbe9ff, 0x1d3b47, 1.5))
  const key = new THREE.DirectionalLight(0xfff1dc, 2.0)
  // Temporary pin-style comparison (B/C): key light higher and more frontal so the top face reads.
  if (keyFromFront) key.position.set(-0.4, 1.3, 1.2)
  else key.position.set(-0.5, 0.9, 1)
  scene.add(key)
  const rim = new THREE.DirectionalLight(0x6fd3ff, 1.4)
  rim.position.set(1, 0.4, -0.6)
  scene.add(rim)
}
