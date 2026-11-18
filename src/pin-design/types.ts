export const SHAPE_KINDS = [
  'sphere', 'cube', 'cone', 'cylinder', 'pyramid', 'torus', 'capsule', 'octahedron', 'heart',
] as const
export type ShapeKind = (typeof SHAPE_KINDS)[number]

export const SHAPE_SIZES = ['S', 'M', 'L'] as const
export type ShapeSize = (typeof SHAPE_SIZES)[number]

export const GAP_VALUES = [0, 1, 2] as const
export type Gap = (typeof GAP_VALUES)[number]

export const SCHEMA_VERSION = 1
export const PALETTE_VERSION = 1
export const MIN_SHAPES = 1
export const MAX_SHAPES = 3
export const ROTATION_STEP = 15
export const MAX_ROTATION = 345
export const MAX_COLOR_INDEX = 47

/** One shape of a pin; array order in `shapes` is bottom to top. */
export interface PinShape {
  shape: ShapeKind
  /** Palette index 0-47. */
  color: number
  size: ShapeSize
  /** Degrees, multiple of 15 in 0-345. No Z rotation exists. */
  rotX: number
  rotY: number
  /** Gap above this shape, in renderer units 0-2. */
  gapAbove: Gap
}

/** Pin_Design schema version 1 (Baseline 7, Requirement 6). No positions are stored. */
export interface PinDesign {
  schemaVersion: typeof SCHEMA_VERSION
  paletteVersion: typeof PALETTE_VERSION
  shapes: PinShape[]
}

export type PinDesignResult = { ok: true; value: PinDesign } | { ok: false; error: string }