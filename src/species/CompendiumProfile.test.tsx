import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import CompendiumProfile from './CompendiumProfile'
import { pike, sampleProfile } from './catalogue.fixtures.test-support'
import type { SpeciesProfile } from './catalogue'

function show(changes: Partial<SpeciesProfile>) {
  const profile = { ...sampleProfile(pike), artReviewedOn: '2026-12-01', ...changes }
  render(<CompendiumProfile profile={profile} lang="en" artworkBase="/" />)
}

describe('publication readiness line', () => {
  it('shows the fact-check date for a verified profile and no duplicate "Facts reviewed" line', () => {
    show({ readiness: 'verified', factsReviewedOn: '2026-11-30' })
    expect(screen.getByText(/^Fact-checked/).textContent).toBe('Fact-checked 2026-11-30')
    expect(screen.getByText('Artwork visually reviewed').textContent).toContain('2026-12-01')
    expect(screen.queryByText(/Facts reviewed/)).toBeNull()
    expect(screen.queryByText(/not separately fact-checked/)).toBeNull()
  })
  it('says an approved profile is not separately fact-checked', () => {
    show({ readiness: 'approved', factsReviewedOn: null })
    expect(screen.getByText('Approved for publication · not separately fact-checked')).toBeTruthy()
    expect(screen.queryByText(/^Fact-checked/)).toBeNull()
  })
  it('shows no readiness line for editorial-review drafts', () => {
    show({ readiness: undefined, factsReviewedOn: null })
    expect(screen.queryByText(/Fact-checked|Approved for publication/)).toBeNull()
    expect(screen.getByText('Artwork visually reviewed')).toBeTruthy()
  })
})
