import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { SpeciesContentState } from '../../species/speciesContent'
import PinSpeciesCompact, { NO_FULL_PROFILE, NO_VERIFIED_INFO } from './PinSpeciesCompact'

const facts = { size: '11–22 cm', habitat: 'Lakes', diet: null, baits: [] as string[] }
const published = (over: Partial<typeof facts> = {}): SpeciesContentState => ({
  status: 'published', names: { en: 'Pike' }, scientificName: 'Esox lucius', facts: { ...facts, ...over }, illustration: '/x.webp',
})
function mount(content: SpeciesContentState, onView?: () => void) {
  const onBack = vi.fn()
  render(<PinSpeciesCompact speciesId={2} name="Northern pike" scientificName="Esox lucius" content={content}
    backLabel="Back to fishing spot" onBack={onBack} onViewCompendium={onView} />)
  return { onBack }
}

describe('PinSpeciesCompact', () => {
  it('shows present facts, a neutral text for missing ones, and no invented baits', () => {
    mount(published(), vi.fn())
    expect(screen.getByRole('heading', { name: 'Northern pike' })).toBeTruthy()
    expect(screen.getByText('11–22 cm')).toBeTruthy()
    expect(screen.getByText('Lakes')).toBeTruthy()
    expect(screen.getAllByText(NO_VERIFIED_INFO)).toHaveLength(2) // diet + baits
    expect(screen.getByAltText('Northern pike')).toBeTruthy()
  })
  it('lists baits only when the profile has them', () => {
    mount(published({ baits: ['Soft plastics', 'Spinners'] }))
    expect(screen.getByText('Soft plastics, Spinners')).toBeTruthy()
  })
  it('offers View in Fish Compendium only when a handler exists, and Back always', () => {
    const onView = vi.fn()
    const { onBack } = mount(published(), onView)
    fireEvent.click(screen.getByRole('button', { name: 'View in Fish Compendium' }))
    expect(onView).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Back to fishing spot' }))
    expect(onBack).toHaveBeenCalledTimes(1)
  })
  it('unavailable: neutral note, no link, no fact fields', () => {
    mount({ status: 'unavailable' })
    expect(screen.getByText(NO_FULL_PROFILE)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'View in Fish Compendium' })).toBeNull()
    expect(screen.queryByText(NO_VERIFIED_INFO)).toBeNull()
    expect(screen.getByRole('heading', { name: 'Northern pike' })).toBeTruthy()
  })
  it('loading shows no link either', () => {
    mount({ status: 'loading' })
    expect(screen.queryByRole('button', { name: 'View in Fish Compendium' })).toBeNull()
  })
})
