import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import WaveBorder from './WaveBorder'
import CornerFlourish from './CornerFlourish'

describe('ornaments', () => {
  it.each([
    ['WaveBorder', <WaveBorder key="w" className="ornament--wave-top" />],
    ['CornerFlourish', <CornerFlourish key="c" corner="top-left" />],
  ])('%s is decorative, unfocusable and ignores pointer events', (_name, element) => {
    const { container } = render(element)
    const svg = container.querySelector('svg')!
    expect(svg.getAttribute('aria-hidden')).toBe('true')
    expect(svg.getAttribute('focusable')).toBe('false')
    expect(svg.style.pointerEvents).toBe('none')
    expect(container.querySelectorAll('a, button, input, select, [tabindex]').length).toBe(0)
  })
})
