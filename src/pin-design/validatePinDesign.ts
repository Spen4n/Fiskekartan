import {
  GAP_VALUES, MAX_COLOR_INDEX, MAX_ROTATION, MAX_SHAPES, MIN_SHAPES, PALETTE_VERSION, ROTATION_STEP,
  SCHEMA_VERSION, SHAPE_KINDS, SHAPE_SIZES,
  type PinDesign, type PinDesignResult,
} from './types.ts'

const DESIGN_KEYS = ['paletteVersion', 'schemaVersion', 'shapes']
const SHAPE_KEYS = ['color', 'gapAbove', 'rotX', 'rotY', 'shape', 'size']

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

const hasExactKeys = (o: Record<string, unknown>, keys: string[]) => {
  const own = Object.keys(o).sort()
  return own.length === keys.length && own.every((k, i) => k === keys[i])
}

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v)

const isRotation = (v: unknown) => isInt(v) && v >= 0 && v <= MAX_ROTATION && v % ROTATION_STEP === 0

/**
 * Validates a Pin_Design (schemaVersion 1). Same rules as the SQL function
 * public.is_valid_pin_design; both are checked against the shared fixtures.
 */
export function validatePinDesign(value: unknown): PinDesignResult {
  if (!isPlainObject(value) || !hasExactKeys(value, DESIGN_KEYS)) return { ok: false, error: 'keys' }
  if (value.schemaVersion !== SCHEMA_VERSION) return { ok: false, error: 'schemaVersion' }
  if (value.paletteVersion !== PALETTE_VERSION) return { ok: false, error: 'paletteVersion' }
  const shapes = value.shapes
  if (!Array.isArray(shapes) || shapes.length < MIN_SHAPES || shapes.length > MAX_SHAPES) {
    return { ok: false, error: 'shapes' }
  }
  for (const s of shapes) {
    if (!isPlainObject(s) || !hasExactKeys(s, SHAPE_KEYS)) return { ok: false, error: 'shape keys' }
    if (!(SHAPE_KINDS as readonly unknown[]).includes(s.shape)) return { ok: false, error: 'shape' }
    if (!isInt(s.color) || s.color < 0 || s.color > MAX_COLOR_INDEX) return { ok: false, error: 'color' }
    if (!(SHAPE_SIZES as readonly unknown[]).includes(s.size)) return { ok: false, error: 'size' }
    if (!isRotation(s.rotX) || !isRotation(s.rotY)) return { ok: false, error: 'rotation' }
    if (!(GAP_VALUES as readonly unknown[]).includes(s.gapAbove)) return { ok: false, error: 'gapAbove' }
  }
  return { ok: true, value: value as unknown as PinDesign }
}

export const isValidPinDesign = (value: unknown): value is PinDesign => validatePinDesign(value).ok

/** Parses stored JSON text into a validated design. */
export function parsePinDesign(json: string): PinDesignResult {
  let value: unknown
  try {
    value = JSON.parse(json)
  } catch {
    return { ok: false, error: 'json' }
  }
  return validatePinDesign(value)
}

export const serializePinDesign = (design: PinDesign): string => JSON.stringify(design)