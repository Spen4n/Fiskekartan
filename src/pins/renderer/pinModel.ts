// Shared 3D pin model (moved from spike S1; the spike stays untouched and src/ never imports it).
// 9 shared geometries, at most 48 shared materials (one per palette index), shapes stacked bottom-up.
// The pin appearance is the S1 test design, not the final visual design.
import * as THREE from 'three'
import { PALETTE_V1 } from '../../pin-design/palettes/v1'
import type { PinDesign, ShapeKind } from '../../pin-design/types'

const SIZE: Record<string, number> = { S: 0.6, M: 0.85, L: 1.1 }

function heartGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape()
  s.moveTo(0, -0.5)
  s.bezierCurveTo(0.1, -0.35, 0.5, -0.15, 0.5, 0.15)
  s.bezierCurveTo(0.5, 0.45, 0.15, 0.55, 0, 0.3)
  s.bezierCurveTo(-0.15, 0.55, -0.5, 0.45, -0.5, 0.15)
  s.bezierCurveTo(-0.5, -0.15, -0.1, -0.35, 0, -0.5)
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 0.3,
    bevelEnabled: true,
    bevelSize: 0.05,
    bevelThickness: 0.05,
    bevelSegments: 2,
    curveSegments: 10,
  })
  g.center()
  return g
}

/** At most 9 shared geometries (one per shape kind), unit-sized around the origin. Never disposed. */
export const GEOMETRIES: Record<ShapeKind, THREE.BufferGeometry> = {
  sphere: new THREE.SphereGeometry(0.5, 20, 14),
  cube: new THREE.BoxGeometry(0.8, 0.8, 0.8),
  cone: new THREE.ConeGeometry(0.5, 1, 20),
  cylinder: new THREE.CylinderGeometry(0.4, 0.4, 0.8, 20),
  pyramid: new THREE.ConeGeometry(0.55, 0.9, 4),
  torus: new THREE.TorusGeometry(0.35, 0.13, 10, 24),
  capsule: new THREE.CapsuleGeometry(0.28, 0.5, 6, 14),
  octahedron: new THREE.OctahedronGeometry(0.5),
  heart: heartGeometry(),
}
for (const g of Object.values(GEOMETRIES)) g.computeBoundingBox()

const materials = new Map<number, THREE.MeshStandardMaterial>()

/** Shared material per palette index (at most 48). */
export function material(color: number): THREE.MeshStandardMaterial {
  let m = materials.get(color)
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color: PALETTE_V1[color], roughness: 0.55, metalness: 0.05 })
    materials.set(color, m)
  }
  return m
}
export const materialCount = (): number => materials.size

export interface BuildPinOptions {
  /** Padlock for private pins. */
  padlock: boolean
  /** Flame level 0 to 3 (placeholder look). Optional, defaults to none; flames are not wired up yet. */
  flame?: number
}

/**
 * Builds one pin: shapes stacked bottom-up on the Y axis; base at y = 0.
 *
 * Note (task 19.1 seam): the layout maths (bounding boxes after rotation, stacking with gapAbove,
 * centring) is done here against the shared geometries' bounding boxes. A separate pure
 * `computePinLayout(design)` is not extracted yet; it belongs to 19.1/19.4 completion.
 */
export function buildPin(design: PinDesign, opts: BuildPinOptions): THREE.Group {
  const flame = opts.flame ?? 0
  const group = new THREE.Group()
  let y = 0
  for (const s of design.shapes) {
    const mesh = new THREE.Mesh(GEOMETRIES[s.shape], material(s.color))
    mesh.scale.setScalar(SIZE[s.size])
    mesh.rotation.set((s.rotX * Math.PI) / 180, (s.rotY * Math.PI) / 180, 0)
    mesh.updateMatrix()
    const box = GEOMETRIES[s.shape].boundingBox!.clone().applyMatrix4(mesh.matrix)
    mesh.position.y = y - box.min.y
    mesh.position.x = -(box.min.x + box.max.x) / 2
    mesh.position.z = -(box.min.z + box.max.z) / 2
    group.add(mesh)
    y += box.max.y - box.min.y + s.gapAbove * 0.15
  }
  // Placeholders reuse the shared geometries and palette materials (no extra geometry).
  if (opts.padlock) {
    const body = new THREE.Mesh(GEOMETRIES.cube, material(15))
    body.scale.setScalar(0.3)
    body.position.set(0.55, y + 0.15, 0)
    const shackle = new THREE.Mesh(GEOMETRIES.torus, material(3))
    shackle.scale.setScalar(0.35)
    shackle.position.set(0.55, y + 0.3, 0)
    group.add(body, shackle)
  }
  if (flame > 0) {
    const f = new THREE.Mesh(GEOMETRIES.cone, material(flame === 3 ? 37 : 13))
    f.scale.set(0.35, 0.3 + flame * 0.15, 0.35)
    f.position.set(0, y + 0.35, 0)
    group.add(f)
  }
  group.userData.height = y
  return group
}

export function addLights(scene: THREE.Scene): void {
  scene.add(new THREE.HemisphereLight(0xffffff, 0x334433, 1.6))
  const sun = new THREE.DirectionalLight(0xffffff, 1.8)
  sun.position.set(0.4, 1, 0.8)
  scene.add(sun)
}
