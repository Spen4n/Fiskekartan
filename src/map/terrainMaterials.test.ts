import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { expression, validateStyleMin } from '@maplibre/maplibre-gl-style-spec'
import { OPEN_TERRAIN_FILTER, OPEN_TERRAIN_PATTERN } from './terrainMaterials'
import { applyMapTheme } from './mapTheme'
import { buildMapStyle } from './buildMapStyle'

const compiled = expression.createExpression(OPEN_TERRAIN_PATTERN, "layers[0].paint.fill-pattern")
const mask = expression.createExpression(OPEN_TERRAIN_FILTER, "layers[0].filter")
function evaluate(compilation: typeof compiled, properties: Record<string, string>) {
  if (compilation.result !== 'success') throw Error(JSON.stringify(compilation.value))
  return compilation.value.evaluate({ zoom: 15 }, { type: 3, properties })
}
const read = (file: string) => JSON.parse(readFileSync(`public/map-styles/${file}`, 'utf8'))

describe('geographic terrain materials', () => {
  it.each([
    ['farmland', 'farmland', 'field-ochre'], ['farmland', 'orchard', 'field-green'],
    ['farmland', 'vineyard', 'field-green'], ['grass', 'meadow', 'grassland'],
    ['grass', 'grassland', 'grassland'], ['grass', 'scrub', 'scrubland'],
    ['grass', 'shrubbery', 'scrubland'], ['grass', 'heath', 'heathland'],
    ['grass', 'fell', 'heathland'], ['grass', 'tundra', 'heathland'],
    ['rock', 'bare_rock', 'bare-rock'], ['rock', 'scree', 'scree'],
    ['rock', 'shingle', 'scree'],
  ])('renders %s/%s with its own material', (type, subclass, material) => {
    const properties = { class: type, subclass }
    expect(evaluate(mask, properties)).toBe(true)
    expect(evaluate(compiled, properties)).toBe(`relief:${material}`)
  })
  it.each(['wood', 'ice', 'sand', 'wetland', 'residential', 'unknown'])('excludes %s from open-ground overlay', type => {
    expect(evaluate(mask, { class: type })).toBe(false)
  })
  it('validates the whole style and keeps terrain beneath buildings and transport', () => {
    const base = buildMapStyle(read('fiskekartan.json'))
    const style = applyMapTheme(base, 'archipelago', 'https://example.org/materials')
    expect(validateStyleMin(style)).toEqual([])
    for (const id of ['relief-open-ground', 'relief-sand']) {
      const layer = style.layers.find(l => l.id === id)!
      expect(layer).toMatchObject({ source: 'openmaptiles', 'source-layer': 'landcover', minzoom: 11 })
      for (const above of ['building', 'road_minor']) expect(style.layers.indexOf(layer)).toBeLessThan(style.layers.findIndex(l => l.id === above))
    }
    const sand = style.layers.find(l => l.id === 'relief-sand')!
    const original = base.layers.find(l => l.id === 'landcover_sand')!
    if (sand.type !== 'fill' || original.type !== 'fill') throw Error('Missing sand layers')
    expect(sand.filter).toEqual(original.filter)
  })
  it('ships all terrain assets at both pixel ratios with matching bounds', () => {
    const names = ['field-ochre', 'field-green', 'grassland', 'scrubland', 'bare-rock', 'scree', 'sandland', 'heathland']
    const standard = read('relief/materials.json'), retina = read('relief/materials@2x.json')
    expect(standard['neutral-ground']).toMatchObject({ width: 128, height: 128, pixelRatio: 1 })
    expect(retina['neutral-ground']).toMatchObject({ width: 256, height: 256, pixelRatio: 2 })
    for (const name of names) {
      expect(standard[name]).toMatchObject({ width: 256, height: 256, pixelRatio: 1 })
      expect(retina[name]).toEqual({ x: standard[name].x * 2, y: standard[name].y * 2, width: 512, height: 512, pixelRatio: 2 })
    }
  })
})
