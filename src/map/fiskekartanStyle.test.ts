/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// The globe must be a solid sphere: the underwater scene may show only around it,
// never through land or oceans (Checkpoint 2 redesign, P1).
const style = JSON.parse(
  readFileSync(`${process.cwd()}/public/map-styles/fiskekartan.json`, 'utf8'),
) as { layers: { id: string; type: string; paint?: Record<string, unknown> }[] }

describe('fiskekartan.json globe opacity', () => {
  it('has an opaque land background at every zoom', () => {
    const bg = style.layers.find((l) => l.id === 'background')
    expect(bg?.type).toBe('background')
    const color = bg?.paint?.['background-color']
    // A plain colour string (not a zoom expression) with no alpha channel.
    expect(typeof color).toBe('string')
    expect(color as string).toMatch(/^#[0-9a-fA-F]{6}$/)
    expect(bg?.paint?.['background-opacity']).toBeUndefined()
  })

  it('has opaque water fills', () => {
    const water = style.layers.find((l) => l.id === 'water')
    expect(water?.type).toBe('fill')
    const opacity = water?.paint?.['fill-opacity']
    expect(opacity === undefined || opacity === 1).toBe(true)
  })
})