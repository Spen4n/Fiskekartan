// TEMPORARY pin-style comparison switch (task 19.4 experiment). Remove once the owner has chosen.
// URL query ?pinStyle=a|b|c|d, read once at startup. Default (missing/invalid) = 'a', the current look.
//   a: current static pins   b: static tilt toward the viewer   c: b + slow spin around the pin's own axis
//   d: a (tilt away, a's lighting) + slow spin
export type PinStyle = 'a' | 'b' | 'c' | 'd'

export interface PinStyleFlags {
  /** 'away' = existing view tilt (top leans away); 'toward' = PIN_TILT_DEG toward the viewer. */
  tilt: 'away' | 'toward'
  spin: boolean
  /** Extra front key light (used by B/C). */
  frontKeyLight: boolean
}

export const PIN_STYLE_FLAGS: Record<PinStyle, PinStyleFlags> = {
  a: { tilt: 'away', spin: false, frontKeyLight: false },
  b: { tilt: 'toward', spin: false, frontKeyLight: true },
  c: { tilt: 'toward', spin: true, frontKeyLight: true },
  d: { tilt: 'away', spin: true, frontKeyLight: false },
}

/** B/C: pin top leans toward the viewer by this angle, pivoting at the pin's base. */
export const PIN_TILT_DEG = 25
/** C/D: spin speed around the pin's own vertical axis. */
export const PIN_SPIN_DEG_PER_S = 25
/** C/D: overlay-only redraw rate while the map is idle. */
export const PIN_SPIN_FPS = 12

export function parsePinStyle(search: string): PinStyle {
  const v = new URLSearchParams(search).get('pinStyle')?.toLowerCase()
  return v === 'b' || v === 'c' || v === 'd' ? v : 'a'
}

export const PIN_STYLE: PinStyle = parsePinStyle(typeof window === 'undefined' ? '' : window.location.search)
