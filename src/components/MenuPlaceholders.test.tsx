import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import MenuPlaceholders from './MenuPlaceholders'

vi.mock('./MenuPlaceholders.css', () => ({}))

describe('MenuPlaceholders', () => {
  it('renders Trophies and News as disabled, non-interactive panels', () => {
    const { container } = render(<MenuPlaceholders />)
    for (const name of ['Trophies', 'News']) {
      const heading = screen.getByRole('heading', { name })
      const panel = heading.parentElement!
      expect(panel.getAttribute('aria-disabled')).toBe('true')
      expect(panel.classList.contains('menu-placeholder--disabled')).toBe(true)
      expect(panel.hasAttribute('tabindex')).toBe(false)
      expect(panel.tagName).toBe('DIV')
      expect(() => fireEvent.click(panel)).not.toThrow()
    }
    expect(screen.queryAllByRole('button')).toHaveLength(0)
    expect(screen.queryAllByRole('link')).toHaveLength(0)
    expect(container.querySelectorAll('[tabindex]')).toHaveLength(0)
  })
})
