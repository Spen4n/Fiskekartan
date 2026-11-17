import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import MainMenuOverlay from './MainMenuOverlay'
import { MapContext } from './MapContext'

describe('MainMenuOverlay', () => {
  it('sidebar focusables are the four nav buttons then the continent select', () => {
    const { container } = render(
      <MapContext.Provider value={{ map: null, mapView: false }}>
        <MainMenuOverlay />
      </MapContext.Provider>,
    )
    const aside = container.querySelector('aside')!
    const focusables = Array.from(
      aside.querySelectorAll('a[href], button, input, select, textarea, [tabindex]'),
    )
    expect(focusables.map((el) => el.tagName)).toEqual([
      'BUTTON',
      'BUTTON',
      'BUTTON',
      'BUTTON',
      'SELECT',
    ])
    expect(aside.querySelectorAll('svg.ornament').length).toBeGreaterThan(0)
    aside.querySelectorAll('svg.ornament').forEach((svg) => {
      expect(svg.getAttribute('aria-hidden')).toBe('true')
    })
  })
})
