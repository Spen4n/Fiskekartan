import fc from 'fast-check'
import { GAP_VALUES, SHAPE_KINDS, SHAPE_SIZES, type PinDesign, type PinShape } from './types.ts'

export const rotationArb = fc.integer({ min: 0, max: 23 }).map((n) => n * 15)

export const shapeArb: fc.Arbitrary<PinShape> = fc.record({
  shape: fc.constantFrom(...SHAPE_KINDS),
  color: fc.integer({ min: 0, max: 47 }),
  size: fc.constantFrom(...SHAPE_SIZES),
  rotX: rotationArb,
  rotY: rotationArb,
  gapAbove: fc.constantFrom(...GAP_VALUES),
})

export const validDesignArb: fc.Arbitrary<PinDesign> = fc.record({
  schemaVersion: fc.constant(1 as const),
  paletteVersion: fc.constant(1 as const),
  shapes: fc.array(shapeArb, { minLength: 1, maxLength: 3 }),
})

type Mutation = (d: Record<string, unknown>, s: Record<string, unknown>) => void

/** Exactly one rule broken per mutation (Property 1). */
export const MUTATIONS: Record<string, fc.Arbitrary<Mutation>> = {
  unknownKey: fc.constant((d) => { d.extra = 1 }),
  unknownShapeKey: fc.constant((_d, s) => { s.glow = true }),
  rotZ: rotationArb.map((r) => (_d, s) => { s.rotZ = r }),
  position: fc.constantFrom('x', 'y', 'z', 'position').map((k) => (_d, s) => { s[k] = 1 }),
  missingKey: fc.constantFrom('shape', 'color', 'size', 'rotX', 'rotY', 'gapAbove').map((k) => (_d, s) => { delete s[k] }),
  noShapes: fc.constant((d) => { d.shapes = [] }),
  fourShapes: fc.constant((d) => {
    const list = d.shapes as unknown[]
    while (list.length < 4) list.push(structuredClone(list[0]))
  }),
  badShape: fc.constantFrom('star', 'Cone', '', 'ring').map((v) => (_d, s) => { s.shape = v }),
  badColor: fc.oneof(fc.integer({ min: 48, max: 1000 }), fc.integer({ min: -1000, max: -1 }), fc.constant(1.5), fc.constant('1')).map((v) => (_d, s) => { s.color = v }),
  badSize: fc.constantFrom('XL', 's', 'm', '', 1).map((v) => (_d, s) => { s.size = v }),
  badRotation: fc.tuple(
    fc.constantFrom('rotX', 'rotY'),
    fc.oneof(fc.integer({ min: 1, max: 14 }), fc.constant(360), fc.constant(-15), fc.constant(7.5), fc.constant('90')),
  ).map(([k, v]) => (_d, s) => { s[k] = v }),
  badGap: fc.constantFrom(3, -1, 0.5, '1').map((v) => (_d, s) => { s.gapAbove = v }),
  badVersion: fc.tuple(fc.constantFrom('schemaVersion', 'paletteVersion'), fc.constantFrom(0, 2, '1')).map(([k, v]) => (d) => { d[k] = v }),
}

export const invalidDesignArb: fc.Arbitrary<unknown> = fc
  .tuple(validDesignArb, fc.oneof(...Object.values(MUTATIONS)))
  .map(([design, mutate]) => {
    const copy = structuredClone(design) as unknown as Record<string, unknown>
    const shapes = copy.shapes as Record<string, unknown>[]
    mutate(copy, shapes[0])
    return copy
  })

/** Valid, single-mutation and arbitrary JSON values (Property 2). */
export const anyDesignLikeArb: fc.Arbitrary<unknown> = fc.oneof(
  validDesignArb, invalidDesignArb, invalidDesignArb, fc.jsonValue(),
)