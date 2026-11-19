import { act, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { PROJECTION_TRANSITION_END } from '../../config/mapConstants'
import { MockMap } from '../../test/maplibreMock'
import { isFlatMapMode, useFlatMapMode } from './flatMapMode'

describe('isFlatMapMode', () => {
  it.each([
    [0, false],
    [4.99, false],
    [PROJECTION_TRANSITION_END - 0.01, false],
    [PROJECTION_TRANSITION_END, true],
    [18, true],
  ])('zoom %s -> %s', (zoom, expected) => {
    expect(isFlatMapMode(zoom)).toBe(expected)
  })
})

function Probe({ map }: { map: MapLibreMap | null }) {
  return <p>{useFlatMapMode(map) ? 'flat' : 'globe'}</p>
}

describe('useFlatMapMode', () => {
  it('follows the map zoom and is false without a map', () => {
    const map = new MockMap()
    map.zoom = 3
    const { rerender } = render(<Probe map={null} />)
    expect(screen.getByText('globe')).toBeTruthy()
    rerender(<Probe map={map as unknown as MapLibreMap} />)
    expect(screen.getByText('globe')).toBeTruthy()
    act(() => map.emitZoom(PROJECTION_TRANSITION_END))
    expect(screen.getByText('flat')).toBeTruthy()
    act(() => map.emitZoom(PROJECTION_TRANSITION_END - 1))
    expect(screen.getByText('globe')).toBeTruthy()
  })
})
