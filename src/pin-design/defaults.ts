import type { PinDesign } from './types.ts'

/**
 * Default pin v1 "Flötet" (the float), bottom to top. Every gapAbove is 0 (D-21).
 * The database seeds the same design in pin_design_defaults version 1.
 */
const flotet: PinDesign = {
  schemaVersion: 1,
  paletteVersion: 1,
  shapes: [
    { shape: 'cone', color: 0, size: 'M', rotX: 180, rotY: 0, gapAbove: 0 },
    { shape: 'sphere', color: 9, size: 'M', rotX: 0, rotY: 0, gapAbove: 0 },
    { shape: 'cylinder', color: 15, size: 'S', rotX: 0, rotY: 0, gapAbove: 0 },
  ],
}

export const FLOTET_V1: Readonly<PinDesign> = Object.freeze(flotet)