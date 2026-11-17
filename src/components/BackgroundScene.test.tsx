import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import BackgroundScene from './BackgroundScene'

describe('BackgroundScene', () => {
  it('renders hidden from assistive tech', () => {
    render(<BackgroundScene reducedMotion={false} />)
    expect(screen.getByTestId('background-scene').getAttribute('aria-hidden')).toBe('true')
  })

  it('is fixed, behind the map and non-interactive', () => {
    render(<BackgroundScene reducedMotion={false} />)
    const el = screen.getByTestId('background-scene')
    expect(el.style.position).toBe('fixed')
    expect(el.style.pointerEvents).toBe('none')
    expect(el.style.zIndex).toBe('0')
  })

  it('reflects the reducedMotion prop', () => {
    const { rerender } = render(<BackgroundScene reducedMotion={false} />)
    const el = screen.getByTestId('background-scene')
    expect(el.getAttribute('data-reduced-motion')).toBe('false')
    rerender(<BackgroundScene reducedMotion />)
    expect(el.getAttribute('data-reduced-motion')).toBe('true')
  })
})
