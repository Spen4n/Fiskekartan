import { describe, expect, it } from 'vitest'
import { isMapView, nextMapView } from './mapViewState'

describe('isMapView', () => {
  it('is false below the threshold and true at or above it', () => {
    expect(isMapView(2.999)).toBe(false)
    expect(isMapView(3)).toBe(true)
    expect(isMapView(3.001)).toBe(true)
  })
})

describe('nextMapView', () => {
  it('keeps the current value until the comparison flips', () => {
    expect(nextMapView(false, 2)).toBe(false)
    expect(nextMapView(false, 4)).toBe(true)
    expect(nextMapView(true, 4)).toBe(true)
    expect(nextMapView(true, 2)).toBe(false)
  })
})
