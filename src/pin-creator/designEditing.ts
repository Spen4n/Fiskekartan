// Pure edit operations on a Pin_Design draft. Every function returns a new design and never changes
// its input. The editor offers only these operations, so a draft built from a valid design stays valid.
import { FLOTET_V1 } from '../pin-design/defaults'
import { MAX_ROTATION, MAX_SHAPES, MIN_SHAPES, ROTATION_STEP, type PinDesign, type PinShape } from '../pin-design/types'

/** The layer a new "Add layer" starts with. */
export const NEW_LAYER: Readonly<PinShape> = Object.freeze({
  shape: 'sphere',
  color: 9,
  size: 'M',
  rotX: 0,
  rotY: 0,
  gapAbove: 0,
})

/** Rotation values the editor offers: 0, 15, ... 345. */
export const ROTATION_VALUES: readonly number[] = Array.from(
  { length: MAX_ROTATION / ROTATION_STEP + 1 },
  (_, i) => i * ROTATION_STEP,
)

export const cloneDesign = (design: PinDesign): PinDesign => ({
  ...design,
  shapes: design.shapes.map((s) => ({ ...s })),
})

/** Flötet as a fresh, editable copy. */
export const defaultDraft = (): PinDesign => cloneDesign(FLOTET_V1 as PinDesign)

export const designsEqual = (a: PinDesign, b: PinDesign): boolean => JSON.stringify(a) === JSON.stringify(b)

export const canAddLayer = (design: PinDesign): boolean => design.shapes.length < MAX_SHAPES
export const canRemoveLayer = (design: PinDesign): boolean => design.shapes.length > MIN_SHAPES

/** Appends a layer on top. Unchanged at the maximum. */
export function addLayer(design: PinDesign): PinDesign {
  if (!canAddLayer(design)) return design
  return { ...design, shapes: [...design.shapes.map((s) => ({ ...s })), { ...NEW_LAYER }] }
}

/** Removes the layer at `index`. Unchanged at the minimum. */
export function removeLayer(design: PinDesign, index: number): PinDesign {
  if (!canRemoveLayer(design) || index < 0 || index >= design.shapes.length) return design
  return { ...design, shapes: design.shapes.filter((_, i) => i !== index).map((s) => ({ ...s })) }
}

/** Moves the layer at `index` by `delta` places in the bottom-to-top array (+1 is up). */
export function moveLayer(design: PinDesign, index: number, delta: -1 | 1): PinDesign {
  const target = index + delta
  if (index < 0 || index >= design.shapes.length || target < 0 || target >= design.shapes.length) return design
  const shapes = design.shapes.map((s) => ({ ...s }))
  ;[shapes[index], shapes[target]] = [shapes[target], shapes[index]]
  return { ...design, shapes }
}

/** Changes properties of one layer. There is no way to set a Z rotation. */
export function updateLayer(
  design: PinDesign,
  index: number,
  change: Partial<Pick<PinShape, 'shape' | 'color' | 'size' | 'rotX' | 'rotY' | 'gapAbove'>>,
): PinDesign {
  if (index < 0 || index >= design.shapes.length) return design
  return { ...design, shapes: design.shapes.map((s, i) => (i === index ? { ...s, ...change } : { ...s })) }
}

/** Next rotation in 15 degree steps, wrapping 345 -> 0 and 0 -> 345. */
export function stepRotation(value: number, direction: -1 | 1): number {
  const steps = MAX_ROTATION / ROTATION_STEP + 1
  const index = Math.round(value / ROTATION_STEP)
  return ((((index + direction) % steps) + steps) % steps) * ROTATION_STEP
}
