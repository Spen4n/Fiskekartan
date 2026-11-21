import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import FishCard from './FishCard'
import { PIKE } from './testing'

describe('FishCard', () => {
  it('passes the species id to onSelect and is named after the species', async () => {
    const onSelect = vi.fn()
    render(<FishCard species={PIKE} onSelect={onSelect} />)
    await userEvent.click(screen.getByRole('button', { name: 'Northern pike' }))
    expect(onSelect).toHaveBeenCalledWith(2)
  })

  it('is not a button without onSelect, and shows the scientific name in italics', () => {
    render(<FishCard species={PIKE} />)
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByText('Esox lucius').tagName).toBe('I')
  })

  it('hides the scientific name in compact size unless asked', () => {
    const { rerender } = render(<FishCard species={PIKE} size="compact" />)
    expect(screen.queryByText('Esox lucius')).toBeNull()
    rerender(<FishCard species={PIKE} size="compact" showScientificName />)
    expect(screen.getByText('Esox lucius')).toBeTruthy()
  })
})
