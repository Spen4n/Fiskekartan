import fc from 'fast-check'
import { describe, expect, it, vi } from 'vitest'
import { CONTINENT_LABEL_LIMB_FADE_END, CONTINENT_LABEL_LIMB_FADE_START, CONTINENT_PRESETS } from '../config/mapConstants'
import { CONTINENT_LABEL_SOURCE_ID } from './buildMapStyle'
import { angularDistance, attachContinentLabelLimbFade, continentVisibility, limbVisibility } from './continentLabelLimbFade'
import { MockMap } from '../test/maplibreMock'
import type { Map as MapLibreMap } from 'maplibre-gl'

const point = fc.tuple(fc.double({ min: -180, max: 180, noNaN: true }), fc.double({ min: -89, max: 89, noNaN: true }))

describe('continent label limb fade', () => {
  it('is fully visible at the view centre and hidden beyond the edge band', () => {
    expect(limbVisibility([15, 50], [15, 50])).toBe(1)
    expect(limbVisibility([0, 0], [CONTINENT_LABEL_LIMB_FADE_START - 1, 0])).toBe(1)
    expect(limbVisibility([0, 0], [CONTINENT_LABEL_LIMB_FADE_END, 0])).toBeCloseTo(0)
    expect(limbVisibility([0, 0], [180, 0])).toBe(0)
    expect(limbVisibility([0, 0], [60, 0])).toBeCloseTo(0.5)
  })

  it('stays in [0, 1] and never increases with distance', () => {
    fc.assert(
      fc.property(point, point, point, (c, a, b) => {
        const va = limbVisibility(c, a)
        const vb = limbVisibility(c, b)
        expect(va).toBeGreaterThanOrEqual(0)
        expect(va).toBeLessThanOrEqual(1)
        if (angularDistance(c, a) <= angularDistance(c, b)) expect(va).toBeGreaterThanOrEqual(vb - 1e-9)
      }),
    )
  })

  it('gives every continent a factor', () => {
    expect(Object.keys(continentVisibility([0, 0]))).toEqual(CONTINENT_PRESETS.map((p) => p.label))
  })

  it('updates the continent source on move and removes its listeners on detach', async () => {
    const map = new MockMap()
    const setData = vi.fn()
    map.sources.set(CONTINENT_LABEL_SOURCE_ID, { setData })
    map.center = { lng: 19, lat: 56 }
    const detach = attachContinentLabelLimbFade(map as unknown as MapLibreMap)
    map.emit('move')
    await new Promise((r) => requestAnimationFrame(() => r(null)))
    expect(setData).toHaveBeenCalledTimes(1)
    const europe = setData.mock.calls[0][0].features[0].properties
    expect(europe).toEqual({ name: 'Europe', vis: 1 })
    detach()
    map.emit('move')
    await new Promise((r) => requestAnimationFrame(() => r(null)))
    expect(setData).toHaveBeenCalledTimes(1)
  })
})