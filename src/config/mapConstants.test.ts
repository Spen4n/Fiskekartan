import { describe, expect, it } from 'vitest'
import {
  CONTINENT_LABEL_MIN_ZOOM,
  CONTINENT_PRESETS,
  DETAIL_LABEL_MIN_ZOOM,
  MAP_MAX_ZOOM,
  MAP_MIN_ZOOM,
  PROJECTION_TRANSITION_END,
  PROJECTION_TRANSITION_START,
  UI_PANEL_THRESHOLD,
} from './mapConstants'

describe('zoom constants', () => {
  it('are strictly ordered', () => {
    expect(MAP_MIN_ZOOM).toBeLessThan(UI_PANEL_THRESHOLD)
    expect(UI_PANEL_THRESHOLD).toBeLessThan(PROJECTION_TRANSITION_START)
    expect(PROJECTION_TRANSITION_START).toBeLessThan(PROJECTION_TRANSITION_END)
    expect(PROJECTION_TRANSITION_END).toBeLessThan(MAP_MAX_ZOOM)
  })

  it('derive label bands from the panel and projection thresholds', () => {
    expect(CONTINENT_LABEL_MIN_ZOOM).toBe(UI_PANEL_THRESHOLD)
    expect(DETAIL_LABEL_MIN_ZOOM).toBe(PROJECTION_TRANSITION_END)
  })
})

describe('CONTINENT_PRESETS', () => {
  it('has seven presets in the specified order', () => {
    expect(CONTINENT_PRESETS.map((p) => p.label)).toEqual([
      'Europe',
      'Asia',
      'Africa',
      'North America',
      'South America',
      'Oceania',
      'Antarctica',
    ])
  })

  it.each(CONTINENT_PRESETS.map((p) => [p.label, p] as const))(
    '%s has a globe-range zoom and valid coordinates',
    (_label, preset) => {
      expect(preset.zoom).toBeGreaterThanOrEqual(MAP_MIN_ZOOM)
      expect(preset.zoom).toBeLessThan(UI_PANEL_THRESHOLD)
      const [lng, lat] = preset.center
      expect(lng).toBeGreaterThanOrEqual(-180)
      expect(lng).toBeLessThanOrEqual(180)
      expect(lat).toBeGreaterThanOrEqual(-90)
      expect(lat).toBeLessThanOrEqual(90)
    },
  )
})
