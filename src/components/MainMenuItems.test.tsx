import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import MainMenuItems from './MainMenuItems'

vi.mock('./MainMenuItems.css', () => ({}))

describe('MainMenuItems', () => {
  it('renders the four items in order as named buttons', () => {
    render(<MainMenuItems />)
    const buttons = screen.getAllByRole('button')
    expect(buttons.map((b) => b.textContent)).toEqual([
      'World Map',
      'Fish Compendium',
      'My Profile',
      'Options',
    ])
    buttons.forEach((b) => expect(b.getAttribute('tabindex')).not.toBe('-1'))
  })

  it('marks World Map as current', () => {
    render(<MainMenuItems />)
    expect(screen.getByRole('button', { name: 'World Map' }).getAttribute('aria-current')).toBe('page')
    expect(screen.getByRole('button', { name: 'Options' }).hasAttribute('aria-current')).toBe(false)
  })

  it('calls onSelect with the item id and tolerates its absence', () => {
    const onSelect = vi.fn()
    const { unmount } = render(<MainMenuItems onSelect={onSelect} />)
    fireEvent.click(screen.getByRole('button', { name: 'My Profile' }))
    expect(onSelect).toHaveBeenCalledWith('my-profile')
    unmount()
    render(<MainMenuItems />)
    expect(() => fireEvent.click(screen.getByRole('button', { name: 'Options' }))).not.toThrow()
  })
})
