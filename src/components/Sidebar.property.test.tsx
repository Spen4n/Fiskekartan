import { act, render } from '@testing-library/react'
import fc from 'fast-check'
import { describe, expect, it, vi } from 'vitest'
import Sidebar from './Sidebar'

vi.mock('./Sidebar.css', () => ({}))

describe('Sidebar properties', () => {
  // Feature: world-map-foundation, Property 2 (panel variant): Sidebar visibility is strictly reversible
  // Validates: Requirements 5 AC-4, 5 AC-6
  it('keeps panel state in sync with mapView after every update', () => {
    const stateArb = fc.record({ mapView: fc.boolean(), reducedMotion: fc.boolean() })
    fc.assert(
      fc.property(fc.array(stateArb, { minLength: 1, maxLength: 40 }), (states) => {
        const child = <a href="#x" data-testid="nav-child">World Map</a>
        const first = states[0]
        const { container, rerender, unmount } = render(
          <Sidebar mapView={first.mapView} reducedMotion={first.reducedMotion}>{child}</Sidebar>,
        )
        const aside = container.querySelector('aside')!
        try {
          for (const s of states) {
            act(() => {
              rerender(
                <Sidebar mapView={s.mapView} reducedMotion={s.reducedMotion}>{child}</Sidebar>,
              )
            })
            const current = container.querySelector('aside')
            expect(current).toBe(aside)
            expect(current!.getAttribute('data-map-view')).toBe(String(s.mapView))
            expect(current!.getAttribute('data-reduced-motion')).toBe(String(s.reducedMotion))
            if (s.mapView) {
              expect(current!.getAttribute('aria-hidden')).toBe('true')
              expect(current!.hasAttribute('inert')).toBe(true)
            } else {
              expect(current!.hasAttribute('aria-hidden')).toBe(false)
              expect(current!.hasAttribute('inert')).toBe(false)
            }
            expect(current!.querySelector('nav a[data-testid="nav-child"]')).not.toBeNull()
          }
        } finally {
          unmount()
        }
      }),
      { numRuns: 100 },
    )
  })
})
