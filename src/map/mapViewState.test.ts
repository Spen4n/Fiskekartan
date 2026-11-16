import { describe, expect, it } from 'vitest'
import { isMapView, nextMapView } from './mapViewState'

describe('isMapView', () => {
  it('is false below the threshold and true at or above it', () => {
    expect(isMapView(4.999)).toBe(false)
    expect(isMapView(5)).toBe(true)
    expect(isMapView(5.001)).toBe(true)
  })
})

describe('nextMapView', () => {
  it('keeps the current value until the comparison flips', () => {
    expect(nextMapView(false, 3)).toBe(false)
    expect(nextMapView(false, 6)).toBe(true)
    expect(nextMapView(true, 6)).toBe(true)
    expect(nextMapView(true, 4)).toBe(false)
  })
})
