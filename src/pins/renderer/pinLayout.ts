// Pure, renderer-independent pin layout (Requirements 7.5 and 7.6, Property 4).
// No three.js import: the map pins and the Pin Creator preview share this one layout.
//
// Each shape kind has an abstract local bounding box (SHAPE_BOXES, matching shapeGeometry.ts).
// For every shape the box is scaled by its size and rotated with the same maths as three.js
// (Euler order XYZ with no Z rotation: a point is rotated about Y first, then about X). The
// bounding box of the eight rotated corners gives the shape's height and its centre. Shapes are
// then stacked bottom-up from y = 0 with a gap of GAP_UNIT per `gapAbove` step and each box is
// centred on the common Y axis (x = z = 0). The last shape's `gapAbove` adds nothing.
import type { PinDesign, ShapeKind, ShapeSize } from '../../pin-design/types'

export interface Vec3 {
  x: number
  y: number
  z: number
}

export interface Box {
  min: Vec3
  max: Vec3
}

/** Uniform scale per size. */
export const SIZE_SCALE: Readonly<Record<ShapeSize, number>> = { S: 0.6, M: 0.85, L: 1.1 }

/** Renderer units per `gapAbove` step. */
export const GAP_UNIT = 0.15

/** Local bounding boxes (unscaled, unrotated), centred on the origin. Checked against the real geometries. */
export const SHAPE_BOXES: Readonly<Record<ShapeKind, Box>> = {
  sphere: sym(0.5, 0.5, 0.5),
  cube: sym(0.4, 0.4, 0.4),
  cone: sym(0.42, 0.5, 0.42),
  cylinder: sym(0.3, 0.5, 0.3),
  pyramid: sym(0.44, 0.45, 0.44),
  torus: sym(0.5, 0.5, 0.14),
  capsule: sym(0.3, 0.5, 0.3),
  octahedron: sym(0.45, 0.6, 0.45),
  heart: sym(0.5605, 0.5435, 0.19),
}

function sym(x: number, y: number, z: number): Box {
  return { min: { x: -x, y: -y, z: -z }, max: { x, y, z } }
}

export interface ShapePlacement {
  shape: ShapeKind
  /** Mesh position: puts the rotated box on the Y axis at its stacked height. */
  position: Vec3
  /** Radians, Euler order XYZ (rotZ is always 0). */
  rotation: Vec3
  /** Uniform scale. */
  scale: number
  /** The shape's bounding box after scale, rotation and position. */
  box: Box
}

export interface PinLayout {
  shapes: ShapePlacement[]
  /** Top of the last shape's bounding box; the base is at y = 0. */
  height: number
}

const DEG = Math.PI / 180

/** Bounding box of a local box after uniform scale and rotation (X and Y, in degrees), about the origin. */
export function rotatedBox(box: Box, scale: number, rotXDeg: number, rotYDeg: number): Box {
  const cx = Math.cos(rotXDeg * DEG)
  const sx = Math.sin(rotXDeg * DEG)
  const cy = Math.cos(rotYDeg * DEG)
  const sy = Math.sin(rotYDeg * DEG)
  const min = { x: Infinity, y: Infinity, z: Infinity }
  const max = { x: -Infinity, y: -Infinity, z: -Infinity }
  for (const px of [box.min.x, box.max.x]) {
    for (const py of [box.min.y, box.max.y]) {
      for (const pz of [box.min.z, box.max.z]) {
        const x0 = px * scale
        const y0 = py * scale
        const z0 = pz * scale
        // Rotate about Y, then about X.
        const x1 = cy * x0 + sy * z0
        const z1 = -sy * x0 + cy * z0
        const y2 = cx * y0 - sx * z1
        const z2 = sx * y0 + cx * z1
        min.x = Math.min(min.x, x1)
        max.x = Math.max(max.x, x1)
        min.y = Math.min(min.y, y2)
        max.y = Math.max(max.y, y2)
        min.z = Math.min(min.z, z2)
        max.z = Math.max(max.z, z2)
      }
    }
  }
  return { min, max }
}

/** Lays out a validated Pin_Design: shapes bottom-up on the Y axis, base at y = 0. */
export function computePinLayout(design: PinDesign): PinLayout {
  const shapes: ShapePlacement[] = []
  let bottom = 0
  let height = 0
  for (let i = 0; i < design.shapes.length; i++) {
    const s = design.shapes[i]
    const scale = SIZE_SCALE[s.size]
    const local = rotatedBox(SHAPE_BOXES[s.shape], scale, s.rotX, s.rotY)
    const position = {
      x: -(local.min.x + local.max.x) / 2,
      y: bottom - local.min.y,
      z: -(local.min.z + local.max.z) / 2,
    }
    const box: Box = {
      min: { x: local.min.x + position.x, y: local.min.y + position.y, z: local.min.z + position.z },
      max: { x: local.max.x + position.x, y: local.max.y + position.y, z: local.max.z + position.z },
    }
    shapes.push({ shape: s.shape, position, rotation: { x: s.rotX * DEG, y: s.rotY * DEG, z: 0 }, scale, box })
    height = box.max.y
    bottom = height + s.gapAbove * GAP_UNIT
  }
  return { shapes, height }
}
