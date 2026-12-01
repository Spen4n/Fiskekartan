import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { CHAR, PERCH, PIKE, TROUT } from '../../species/testing'
import FishRow from './FishRow'

describe('FishRow', () => {
  it('renders the species in the order given (the pin sort_order)', () => {
    render(<FishRow species={[TROUT, PERCH, PIKE]} onOpenSpecies={vi.fn()} />)
    const names = Array.from(document.querySelectorAll('.pin-popup__fish .fish-card__name')).map((n) => n.textContent)
    expect(names).toEqual(['Brown trout', 'European perch', 'Northern pike'])
  })

  it('a click reports the stable species id', () => {
    const onOpen = vi.fn()
    render(<FishRow species={[TROUT, PIKE]} onOpenSpecies={onOpen} />)
    fireEvent.click(screen.getByRole('button', { name: 'Northern pike' }))
    expect(onOpen).toHaveBeenCalledWith(PIKE.id)
  })

  it('touch and pointer gestures on the row never reach the map underneath', () => {
    const outside = vi.fn()
    document.body.addEventListener('touchmove', outside)
    document.body.addEventListener('touchstart', outside)
    document.body.addEventListener('pointerdown', outside)
    try {
      render(<FishRow species={[TROUT, PERCH, PIKE, CHAR]} onOpenSpecies={vi.fn()} />)
      const row = screen.getByRole('list', { name: 'Fish species' })
      for (const type of ['touchstart', 'touchmove', 'pointerdown'])
        row.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }))
      expect(outside).not.toHaveBeenCalled()
    } finally {
      document.body.removeEventListener('touchmove', outside)
      document.body.removeEventListener('touchstart', outside)
      document.body.removeEventListener('pointerdown', outside)
    }
  })
})
