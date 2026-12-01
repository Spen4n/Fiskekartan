import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { PERCH, PIKE, TROUT } from '../../species/testing'
import FishRow from './FishRow'

describe('FishRow', () => {
  it('renders the species in the order given (the pin sort_order)', () => {
    render(<FishRow species={[TROUT, PERCH, PIKE]} onOpenSpecies={vi.fn()} />)
    const names = Array.from(document.querySelectorAll('.pin-popup__fish .fish-card__name')).map((n) => n.textContent)
    expect(names).toEqual(['Brown trout', 'European perch', 'Northern pike'])
  })
})
