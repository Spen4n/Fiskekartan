import { beforeEach, describe, expect, it } from 'vitest'
import {
  GPUInitializationError,
  MockMap,
  failNextMapConstruction,
  resetMaplibreMock,
} from './maplibreMock'

describe('maplibre mock', () => {
  beforeEach(() => resetMaplibreMock())

  it('delivers emitted events to listeners and records calls', () => {
    const map = new MockMap()
    const seen: number[] = []
    map.on('zoom', () => seen.push(map.getZoom()))
    map.emitZoom(6)
    map.setMinZoom(1)
    expect(seen).toEqual([6])
    expect(map.setMinZoom).toHaveBeenCalledWith(1)
    expect(MockMap.instances).toHaveLength(1)
  })

  it('throws GPUInitializationError once when requested', () => {
    failNextMapConstruction()
    expect(() => new MockMap()).toThrow(GPUInitializationError)
    expect(() => new MockMap()).not.toThrow()
  })
})
