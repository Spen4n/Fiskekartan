import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { StyleSpecification } from 'maplibre-gl'
import { buildMapStyle } from './buildMapStyle'
import { applyMapTheme } from './mapTheme'

const read = (file: string) => JSON.parse(readFileSync(`${process.cwd()}/public/map-styles/${file}`, 'utf8'))
const base: StyleSpecification = buildMapStyle(read('fiskekartan.json'))
const atlas = 'https://example.org/map-styles/relief/materials'
const result = applyMapTheme(base, 'archipelago', atlas)

describe('archipelago detail map', () => {
  it('leaves base selectable and preserves geography, projection and application labels', () => {
    expect(applyMapTheme(base, 'base', atlas)).toBe(base)
    expect(result.sources).toEqual(base.sources)
    expect(result.projection).toEqual(base.projection)
    expect(result.sky).toEqual(base.sky)
    expect(result.layers.filter(l => l.type === 'symbol')).toEqual(base.layers.filter(l => l.type === 'symbol'))
    expect(result.layers.filter(l => !l.id.startsWith('relief-')).map(l => l.id)).toEqual(base.layers.map(l => l.id))
    expect(base.layers.some(l => l.id.startsWith('relief-'))).toBe(false)
  })
  it('uses exactly the mapped forest mask and keeps trees below water, roads and buildings', () => {
    const wood = base.layers.find(l => l.id === 'landcover_wood')!
    const forest = result.layers.find(l => l.id === 'relief-forest')!
    expect(forest).toMatchObject({ type: 'fill', source: 'openmaptiles', 'source-layer': 'landcover' })
    if (forest.type !== 'fill' || wood.type !== 'fill') throw Error('Missing polygon layers')
    expect(forest.filter).toEqual(wood.filter)
    for (const id of ['water', 'road_minor', 'building']) {
      expect(result.layers.indexOf(forest)).toBeLessThan(result.layers.findIndex(l => l.id === id))
    }
    for (const layer of result.layers.filter(l => l.id.startsWith('relief-'))) {
      expect(layer.minzoom).toBeGreaterThanOrEqual(11)
    }
  })
  it('blends the detail palette from zoom 10 to 11 and keeps terrain textures from zoom 11', () => {
    const paint = (id: string, key: string) =>
      (result.layers.find(l => l.id === id) as { paint?: Record<string, unknown> } | undefined)?.paint?.[key] as unknown[]
    for (const [id, key] of [['background', 'background-color'], ['water', 'fill-color'], ['road_minor', 'line-color']]) {
      const expr = paint(id, key)
      expect(expr.slice(0, 3)).toEqual(['interpolate', ['linear'], ['zoom']])
      expect([expr[expr.length - 4], expr[expr.length - 2]]).toEqual([10, 11])
    }
    expect(result.layers.filter(l => l.id.startsWith('relief-')).map(l => l.minzoom ?? 0).sort((a, b) => a - b)[0]).toBe(11)
  })
  it('preserves default icons and has complete equivalent sprite indices at both resolutions', () => {
    expect(result.sprite).toEqual([{id:'default',url:base.sprite},{id:'relief',url:atlas}])
    for (const name of ['materials','materials@2x']) {
      const ratio = name.endsWith('@2x') ? 2 : 1
      const index = read('relief/' + name + '.json')
      for (const [key, size] of Object.entries({grove:512,crowns:512,stone:128,water:128,meadow:128})) {
        expect(index[key]).toMatchObject({width:size*ratio,height:size*ratio,pixelRatio:ratio})
      }
    }
  })
})
