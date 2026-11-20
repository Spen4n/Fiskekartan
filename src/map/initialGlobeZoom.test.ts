import { describe, expect, it } from 'vitest'
import { MAP_MIN_ZOOM, UI_PANEL_THRESHOLD } from '../config/mapConstants'
import { globeScreenDiameter, initialGlobeZoom } from './initialGlobeZoom'

describe('initialGlobeZoom', () => {
  it('returns exactly 1.5 for desktop-sized viewports', () => {
    expect(initialGlobeZoom(1920, 1080)).toBe(1.5)
    expect(initialGlobeZoom(1366, 768)).toBe(1.5)
    expect(initialGlobeZoom(768, 1024)).toBe(1.5)
    expect(initialGlobeZoom(1024, 500)).toBe(1.5)
  })

  it('uses a smaller zoom on narrow portrait phones', () => {
    for (const [w, h] of [[360, 780], [375, 667], [390, 844], [412, 915], [320, 568]]) {
      const zoom = initialGlobeZoom(w, h)
      expect(zoom).toBeLessThan(1.5)
      expect(zoom).toBeGreaterThanOrEqual(MAP_MIN_ZOOM)
    }
  })

  it('fits the globe inside a 375 px wide viewport with margin', () => {
    const zoom = initialGlobeZoom(375, 667)
    expect(globeScreenDiameter(zoom, 667)).toBeLessThanOrEqual(375 * 0.9)
  })

  it('accounts for the smaller dimension on landscape phones', () => {
    const zoom = initialGlobeZoom(844, 390)
    expect(zoom).toBeLessThan(1.5)
    expect(globeScreenDiameter(zoom, 390)).toBeLessThanOrEqual(390 * 0.9)
  })

  it('never goes below MAP_MIN_ZOOM or reaches UI_PANEL_THRESHOLD', () => {
    for (const [w, h] of [[200, 300], [320, 480], [1, 1], [5000, 5000], [844, 300]]) {
      const zoom = initialGlobeZoom(w, h)
      expect(zoom).toBeGreaterThanOrEqual(MAP_MIN_ZOOM)
      expect(zoom).toBeLessThan(UI_PANEL_THRESHOLD)
    }
  })

  it('falls back to the desktop zoom for invalid sizes', () => {
    expect(initialGlobeZoom(0, 0)).toBe(1.5)
    expect(initialGlobeZoom(Number.NaN, 600)).toBe(1.5)
  })
})
