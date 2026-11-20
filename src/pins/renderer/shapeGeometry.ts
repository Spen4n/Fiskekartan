// Builders for the nine pin shape geometries. Pure three.js, no caching (see geometryCache.ts).
// Every shape is built around the origin and fits roughly a unit cube. The per-shape bounding boxes
// in pinLayout.ts (SHAPE_BOXES) must match these geometries; shapeGeometry tests compare the two.
// Silhouette goals: soft bevels on "solid" shapes, crisp flat faces on the pyramid and the gem
// (octahedron), moderate segment counts (a 3-shape pin stays under about 3000 triangles).
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { ShapeKind } from '../../pin-design/types'

const RADIAL = 24

function lathe(profile: ReadonlyArray<readonly [number, number]>, segments = RADIAL): THREE.BufferGeometry {
  return new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), segments)
}

/** Flat-shaded mesh from explicit counter-clockwise (outward) triangles. */
function flatMesh(triangles: ReadonlyArray<readonly [THREE.Vector3, THREE.Vector3, THREE.Vector3]>): THREE.BufferGeometry {
  const positions: number[] = []
  for (const tri of triangles) for (const v of tri) positions.push(v.x, v.y, v.z)
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  g.computeVertexNormals()
  return g
}

/** Soft cone: slender, tip up, bevelled base edge. Height 1, base radius 0.42. */
function coneGeometry(): THREE.BufferGeometry {
  return lathe([[0, -0.5], [0.36, -0.5], [0.4054, -0.4846], [0.42, -0.44], [0, 0.5]])
}

/** Slender rod with bevelled rims (a float stick, a candle): height 1, radius 0.3. */
function cylinderGeometry(): THREE.BufferGeometry {
  const r = 0.3
  const h = 0.5
  const b = 0.05
  const k = b * Math.SQRT1_2
  return lathe(
    [
      [0, -h], [r - b, -h], [r - b + k, -h + b - k], [r, -h + b],
      [r, h - b], [r - b + k, h - b + k], [r - b, h], [0, h],
    ],
    20,
  )
}

/** Square pyramid with flat faces, base corners on the diagonals so a face looks toward the viewer. */
function pyramidGeometry(): THREE.BufferGeometry {
  const a = 0.44
  const y0 = -0.45
  const apex = new THREE.Vector3(0, 0.45, 0)
  const c = [
    new THREE.Vector3(-a, y0, -a),
    new THREE.Vector3(a, y0, -a),
    new THREE.Vector3(a, y0, a),
    new THREE.Vector3(-a, y0, a),
  ] as const
  const tris: Array<[THREE.Vector3, THREE.Vector3, THREE.Vector3]> = []
  for (let i = 0; i < 4; i++) tris.push([c[(i + 1) % 4], c[i], apex])
  tris.push([c[0], c[1], c[2]], [c[0], c[2], c[3]])
  return flatMesh(tris)
}

/** Gem: octahedron stretched upward, flat faces. */
function octahedronGeometry(): THREE.BufferGeometry {
  const g = new THREE.OctahedronGeometry(0.5)
  g.scale(0.9, 1.2, 0.9)
  return g
}

/** Plump heart, bevelled front and back, faces +Z. */
function heartGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape()
  s.moveTo(0, -0.5)
  s.bezierCurveTo(0.1, -0.35, 0.5, -0.15, 0.5, 0.15)
  s.bezierCurveTo(0.5, 0.45, 0.15, 0.55, 0, 0.3)
  s.bezierCurveTo(-0.15, 0.55, -0.5, 0.45, -0.5, 0.15)
  s.bezierCurveTo(-0.5, -0.15, -0.1, -0.35, 0, -0.5)
  const extruded = new THREE.ExtrudeGeometry(s, {
    depth: 0.22,
    bevelEnabled: true,
    bevelSize: 0.06,
    bevelThickness: 0.08,
    bevelSegments: 3,
    curveSegments: 10,
  })
  extruded.center()
  // Smooth the bevels but keep the notch and the tip crisp.
  const g = toCreasedNormals(extruded, Math.PI / 4)
  extruded.dispose()
  return g
}

const BUILDERS: Record<ShapeKind, () => THREE.BufferGeometry> = {
  sphere: () => new THREE.SphereGeometry(0.5, 20, 14),
  cube: () => new RoundedBoxGeometry(0.8, 0.8, 0.8, 2, 0.1),
  cone: coneGeometry,
  cylinder: cylinderGeometry,
  pyramid: pyramidGeometry,
  torus: () => new THREE.TorusGeometry(0.36, 0.14, 12, 24),
  capsule: () => new THREE.CapsuleGeometry(0.3, 0.4, 6, 16),
  octahedron: octahedronGeometry,
  heart: heartGeometry,
}

/** Builds a fresh geometry for a shape kind. Use geometryCache.getShapeGeometry in app code. */
export function buildShapeGeometry(kind: ShapeKind): THREE.BufferGeometry {
  const build = BUILDERS[kind]
  if (!build) throw new RangeError(`Unknown shape kind: ${String(kind)}`)
  const g = build()
  g.computeBoundingBox()
  return g
}

export function triangleCount(g: THREE.BufferGeometry): number {
  return (g.index ? g.index.count : g.getAttribute('position').count) / 3
}
