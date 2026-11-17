import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import Sidebar from './Sidebar'

vi.mock('./Sidebar.css', () => ({}))

describe('Sidebar', () => {
  it('renders the main menu navigation landmark', () => {
    render(<Sidebar mapView={false} reducedMotion={false} />)
    expect(screen.getByRole('navigation', { name: 'Main menu' })).toBeTruthy()
  })

  it('is visible when mapView is false', () => {
    const { container } = render(<Sidebar mapView={false} reducedMotion={false} />)
    const aside = container.querySelector('aside')!
    expect(aside.getAttribute('data-map-view')).toBe('false')
    expect(aside.hasAttribute('aria-hidden')).toBe(false)
    expect(aside.hasAttribute('inert')).toBe(false)
  })

  it('is hidden and inert when mapView is true', () => {
    const { container } = render(<Sidebar mapView reducedMotion={false} />)
    const aside = container.querySelector('aside')!
    expect(aside.getAttribute('data-map-view')).toBe('true')
    expect(aside.getAttribute('aria-hidden')).toBe('true')
    expect(aside.hasAttribute('inert')).toBe(true)
  })

  it('marks reduced motion', () => {
    const { container, rerender } = render(<Sidebar mapView={false} reducedMotion />)
    const aside = container.querySelector('aside')!
    expect(aside.getAttribute('data-reduced-motion')).toBe('true')
    rerender(<Sidebar mapView={false} reducedMotion={false} />)
    expect(aside.getAttribute('data-reduced-motion')).toBe('false')
  })
})
