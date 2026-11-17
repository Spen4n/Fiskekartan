import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import FishSilhouettes from './FishSilhouettes'

describe('FishSilhouettes', () => {
  it('renders at least one pike and one perch', () => {
    const { container } = render(<FishSilhouettes reducedMotion={false} />)
    expect(container.querySelectorAll('[data-fish="pike"]').length).toBeGreaterThanOrEqual(1)
    expect(container.querySelectorAll('[data-fish="perch"]').length).toBeGreaterThanOrEqual(1)
  })

  it('is hidden from assistive tech, non-interactive and not focusable', () => {
    const { container } = render(<FishSilhouettes reducedMotion={false} />)
    const fish = container.querySelectorAll<SVGElement>('[data-fish]')
    fish.forEach((el) => {
      expect(el.getAttribute('aria-hidden')).toBe('true')
      expect(el.getAttribute('focusable')).toBe('false')
      expect(el.style.pointerEvents).toBe('none')
    })
    expect(container.querySelectorAll('a, button, input, [tabindex]').length).toBe(0)
  })

  it('marks fish as paused when reducedMotion is true', () => {
    const { container, rerender } = render(<FishSilhouettes reducedMotion={false} />)
    const fish = Array.from(container.querySelectorAll('[data-fish]'))
    fish.forEach((el) => expect(el.classList.contains('fish-silhouette--paused')).toBe(false))
    rerender(<FishSilhouettes reducedMotion />)
    fish.forEach((el) => {
      expect(el.classList.contains('fish-silhouette--paused')).toBe(true)
      expect(el.getAttribute('data-reduced-motion')).toBe('true')
    })
  })
})
