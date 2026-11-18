import { describe, expect, it } from 'vitest'
import {
  CITY_LARGE_MIN_ZOOM,
  CITY_MAJOR_MIN_ZOOM,
  CONTINENT_LABEL_MAX_ZOOM,
  CONTINENT_LABEL_MIN_ZOOM,
  CONTINENT_PRESETS,
  COUNTRY_LABEL_FADE_END,
  COUNTRY_LABEL_FADE_START,
  COUNTRY_LABEL_MIN_ZOOM,
  DETAIL_LABEL_MIN_ZOOM,
  MAP_COLOR_TRANSITION_START,
  MAP_MAX_ZOOM,
  MAP_MIN_ZOOM,
  PROJECTION_TRANSITION_END,
  PROJECTION_TRANSITION_START,
  TERRAIN_TEXTURE_MIN_ZOOM,
  UI_PANEL_THRESHOLD,
} from './mapConstants'

describe('zoom constants', () => {
  it('use the approved values', () => {
    expect(UI_PANEL_THRESHOLD).toBe(3)
    expect([PROJECTION_TRANSITION_START, PROJECTION_TRANSITION_END]).toEqual([5, 7])
    expect(MAP_COLOR_TRANSITION_START).toBe(10)
    expect(TERRAIN_TEXTURE_MIN_ZOOM).toBe(11)
  })

  it('are strictly ordered', () => {
    expect(MAP_MIN_ZOOM).toBeLessThan(UI_PANEL_THRESHOLD)
    expect(UI_PANEL_THRESHOLD).toBeLessThan(PROJECTION_TRANSITION_START)
    expect(PROJECTION_TRANSITION_START).toBeLessThan(PROJECTION_TRANSITION_END)
    expect(PROJECTION_TRANSITION_END).toBeLessThan(MAP_COLOR_TRANSITION_START)
    expect(MAP_COLOR_TRANSITION_START).toBeLessThan(TERRAIN_TEXTURE_MIN_ZOOM)
    expect(TERRAIN_TEXTURE_MIN_ZOOM).toBeLessThan(MAP_MAX_ZOOM)
  })

  it('derive the label hierarchy from the globe and projection thresholds', () => {
    expect(CONTINENT_LABEL_MIN_ZOOM).toBe(MAP_MIN_ZOOM)
    expect(COUNTRY_LABEL_FADE_START).toBe(UI_PANEL_THRESHOLD)
    expect(COUNTRY_LABEL_FADE_END).toBe(PROJECTION_TRANSITION_START)
    expect(CONTINENT_LABEL_MAX_ZOOM).toBe(COUNTRY_LABEL_FADE_END)
    expect(CITY_MAJOR_MIN_ZOOM).toBe(PROJECTION_TRANSITION_START)
    expect(CITY_MAJOR_MIN_ZOOM).toBeLessThan(CITY_LARGE_MIN_ZOOM)
    expect(CITY_LARGE_MIN_ZOOM).toBeLessThan(DETAIL_LABEL_MIN_ZOOM)
    expect(DETAIL_LABEL_MIN_ZOOM).toBe(PROJECTION_TRANSITION_END)
  })

  it('start every country label layer inside the continent-to-country crossfade', () => {
    expect(COUNTRY_LABEL_MIN_ZOOM).toEqual({ label_country_1: 3, label_country_2: 4, label_country_3: 5 })
    for (const zoom of Object.values(COUNTRY_LABEL_MIN_ZOOM)) {
      expect(zoom).toBeGreaterThanOrEqual(COUNTRY_LABEL_FADE_START)
      expect(zoom).toBeLessThanOrEqual(COUNTRY_LABEL_FADE_END)
    }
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

  it('anchors the Europe label over the Baltic Sea', () => {
    expect(CONTINENT_PRESETS[0].labelAnchor).toEqual([19, 56])
  })

  it.each(CONTINENT_PRESETS.map((p) => [p.label, p] as const))(
    '%s has a globe-range zoom and valid coordinates',
    (_label, preset) => {
      // At the threshold the shortcut opens the map view directly (approved).
      expect(preset.zoom).toBeGreaterThanOrEqual(MAP_MIN_ZOOM)
      expect(preset.zoom).toBeLessThanOrEqual(UI_PANEL_THRESHOLD)
      for (const [lng, lat] of [preset.center, preset.labelAnchor ?? preset.center]) {
        expect(lng).toBeGreaterThanOrEqual(-180)
        expect(lng).toBeLessThanOrEqual(180)
        expect(lat).toBeGreaterThanOrEqual(-90)
        expect(lat).toBeLessThanOrEqual(90)
      }
    },
  )
})