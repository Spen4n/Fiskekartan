// Synthetic data: 20 pins in the Stockholm archipelago, seeded designs.
import { SHAPE_KINDS, type PinDesign, type PinShape } from '../../src/pin-design/types.ts'

function rng(seed: number) {
  return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32)
}

export interface SpikePin { lng: number; lat: number; design: PinDesign; padlock: boolean; flame: number }

export function syntheticPins(count = 20, seed = 7): SpikePin[] {
  const r = rng(seed)
  const pins: SpikePin[] = []
  for (let i = 0; i < count; i++) {
    const shapes: PinShape[] = []
    const n = 1 + Math.floor(r() * 3)
    for (let k = 0; k < n; k++) {
      shapes.push({
        shape: SHAPE_KINDS[Math.floor(r() * SHAPE_KINDS.length)],
        color: Math.floor(r() * 48),
        size: (['S', 'M', 'L'] as const)[Math.floor(r() * 3)],
        rotX: Math.floor(r() * 24) * 15,
        rotY: Math.floor(r() * 24) * 15,
        gapAbove: Math.floor(r() * 3) as 0 | 1 | 2,
      })
    }
    pins.push({
      lng: 17.6 + r() * 1.6,
      lat: 59.0 + r() * 0.9,
      design: { schemaVersion: 1, paletteVersion: 1, shapes },
      padlock: r() < 0.3,
      flame: r() < 0.4 ? 1 + Math.floor(r() * 3) : 0,
    })
  }
  return pins
}