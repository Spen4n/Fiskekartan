import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import FishCompendium from './FishCompendium'
import { SpeciesContext } from './SpeciesContext'
import { fakeSpeciesBackend, PERCH } from './testing'
import { char, cod, entries, pike, sampleProfile, sampleReader } from './catalogue.fixtures.test-support'
import type { CatalogueReader, SpeciesProfile } from './catalogue'
import { saveFishLanguage } from './fishLanguage'
import { FirstFishLanguage } from './FishNameLanguage'

function setup(overrides: Partial<CatalogueReader> = {}, initialSpeciesId?: number) {
  const reader = { list: vi.fn(sampleReader.list), profile: vi.fn(sampleReader.profile), ...overrides }
  const backend = fakeSpeciesBackend({ catalogue: reader })
  const onClose = vi.fn()
  render(
    <SpeciesContext.Provider value={backend}>
      <FishCompendium onClose={onClose} initialSpeciesId={initialSpeciesId} />
    </SpeciesContext.Provider>
  )
  return { backend, reader, onClose, user: userEvent.setup() }
}
beforeEach(() => localStorage.setItem('fiskekartan.fishNameLanguage', 'en'))

describe('Fish Compendium for guests', () => {
  it('opens Atlantis with the published collection, all seven continents, and no profile requests', async () => {
    const { reader, backend } = setup()
    expect(screen.getByRole('heading', { name: 'Fish Compendium' })).toBeTruthy()
    expect(
      within(await screen.findByRole('list', { name: 'Fish species' }))
        .getAllByRole('button')
        .map((b) => b.querySelector('strong')?.textContent)
    ).toEqual(['Arctic Char', 'Atlantic Cod', 'Northern Pike'])
    expect(
      within(screen.getByLabelText('Region'))
        .getAllByRole('option')
        .map((o) => o.textContent)
    ).toEqual([
      'Global',
      'Europe',
      'Asia',
      'Africa',
      'North America',
      'South America',
      'Oceania',
      'Antarctica',
    ])
    expect((screen.getByLabelText('Water Type') as HTMLSelectElement).value).toBe('both')
    expect(reader.profile).not.toHaveBeenCalled()
    expect(backend.listSpecies).not.toHaveBeenCalled()
    expect(screen.queryByText('Find on World Map')).toBeNull()
  })
  it('opens a profile by scientific name and changes species from its browser without reopening Atlantis', async () => {
    const { user, reader } = setup()
    const search = await screen.findByLabelText('Search fish')
    await user.type(search, 'lucius')
    await user.click(await screen.findByRole('button', { name: /Northern Pike/ }))
    expect(await screen.findByRole('heading', { name: 'Northern Pike' })).toBeTruthy()
    expect(screen.getByText('Esox lucius').tagName).toBe('I')
    expect(
      within(screen.getByRole('region', { name: 'Key Facts' }))
        .getAllByRole('heading', { level: 3 })
        .map((h) => h.textContent)
    ).toEqual(['Size & Weight', 'Family', 'Diet', 'Habitat'])
    expect(screen.getByText('11–22 cm')).toBeTruthy()
    expect(screen.getByText('Weight gap in fixture')).toBeTruthy()
    expect(screen.getByText('Regional sample only')).toBeTruthy()
    expect(screen.getByText('Habitat gap for gadda')).toBeTruthy()
    expect(screen.queryByText('Preferred Baits')).toBeNull()
    expect(screen.getByAltText('Illustration for Northern Pike').getAttribute('src')).toContain(
      'compendium/images/'
    )
    expect(screen.getByRole('button', { name: /Previous/ }).hasAttribute('disabled')).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Browse Species' }))
    expect((screen.getByLabelText('Search fish') as HTMLInputElement).value).toBe('lucius')
    await user.clear(screen.getByLabelText('Search fish'))
    await user.selectOptions(screen.getByLabelText('Water Type'), 'saltwater')
    await user.click(screen.getByRole('button', { name: /Arctic Char/ }))
    await user.click(await screen.findByRole('button', { name: /Next/ }))
    expect(await screen.findByRole('heading', { name: 'Atlantic Cod' })).toBeTruthy()
    expect(screen.getByText('Description for torsk')).toBeTruthy()
    expect(screen.getByText('Distribution for torsk')).toBeTruthy()
    expect(screen.getByRole('button', { name: /Next/ }).hasAttribute('disabled')).toBe(true)
    await user.click(screen.getByRole('button', { name: /Previous/ }))
    expect(await screen.findByRole('heading', { name: 'Arctic Char' })).toBeTruthy()
    expect(reader.list).toHaveBeenCalledTimes(1)
  })
  it('matches aliases in any language, displays the chosen name and keeps the search local', async () => {
    const { user, reader, backend } = setup()
    await screen.findByRole('list', { name: 'Fish species' })
    await user.selectOptions(screen.getByLabelText('Fish Name Language'), 'sv')
    await user.type(screen.getByLabelText('Search fish'), '_100%')
    await user.click(screen.getByRole('button', { name: /Gädda/ }))
    expect(await screen.findByRole('heading', { name: 'Gädda' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Description' })).toBeTruthy()
    expect(reader.list).toHaveBeenCalledTimes(1)
    expect(backend.searchSpecies).not.toHaveBeenCalled()
  })
  it('distinguishes an empty publication from an empty filter and clears all filters', async () => {
    const { user } = setup()
    await user.selectOptions(await screen.findByLabelText('Region'), 'antarctica')
    await user.click(await screen.findByRole('button', { name: 'Clear filters' }))
    expect(
      within(await screen.findByRole('list', { name: 'Fish species' })).getAllByRole('button')
    ).toHaveLength(3)
  })
  it('never fills an empty public catalogue with draft or register profiles', async () => {
    const { reader, backend } = setup({ list: async () => [] })
    expect(await screen.findByText(/No species profiles have been published/)).toBeTruthy()
    expect(reader.profile).not.toHaveBeenCalled()
    expect(backend.listSpecies).not.toHaveBeenCalled()
    expect(screen.queryByRole('list', { name: 'Fish species' })).toBeNull()
  })
  it('direct map entry keeps registered names accessible when the article is unpublished', async () => {
    const { backend, user, onClose } = setup({}, PERCH.id)
    expect(await screen.findByRole('heading', { name: PERCH.nameEn })).toBeTruthy()
    expect(screen.getByText('A full profile has not been published yet.')).toBeTruthy()
    expect(backend.getSpecies).toHaveBeenCalledWith(PERCH.id)
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledTimes(2)
  })
  it('recovers from list errors and retries a detail without falling back to unreviewed data', async () => {
    const list = vi.fn().mockRejectedValueOnce(Error()).mockResolvedValue(entries)
    const profile = vi.fn().mockRejectedValueOnce(Error()).mockResolvedValue(sampleProfile(pike))
    const { user, backend } = setup({ list, profile })
    await user.click(within(await screen.findByRole('alert')).getByRole('button'))
    await user.click(await screen.findByRole('button', { name: /Northern Pike/ }))
    await user.click(within(await screen.findByRole('alert')).getByRole('button'))
    expect(await screen.findByRole('heading', { name: 'Northern Pike' })).toBeTruthy()
    expect(backend.getSpecies).not.toHaveBeenCalled()
  })
  it('drops slow previous responses when users turn the page quickly', async () => {
    let finish!: (data: SpeciesProfile) => void
    const slow = new Promise<SpeciesProfile>((res) => {
      finish = res
    })
    const profile = vi.fn((id: number, signal: AbortSignal) =>
      id === char.species_id ? slow : sampleReader.profile(id, signal)
    )
    const { user } = setup({ profile }, char.species_id)
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Next/ }).hasAttribute('disabled')).toBe(false)
    )
    await user.click(screen.getByRole('button', { name: /Next/ }))
    expect(await screen.findByRole('heading', { name: 'Atlantic Cod' })).toBeTruthy()
    expect(profile.mock.calls[0][1].aborted).toBe(true)
    await act(async () => {
      finish(sampleProfile(char))
    })
    expect(screen.getByText('Description for torsk')).toBeTruthy()
    expect(screen.queryByText('Description for roding')).toBeNull()
  })
  it('shows illustrated baits only when provided, source attribution, and readable text after an image fails', async () => {
    const p = sampleProfile(cod)
    p.preferredBaits = [
      { category: 'Fixture lure', description: 'Illustrated bait', illustration: p.artwork.desktop },
    ]
    setup({ profile: async () => p }, cod.species_id)
    expect(await screen.findByRole('heading', { name: 'Preferred Baits' })).toBeTruthy()
    expect(screen.getByText('Fixture lure')).toBeTruthy()
    fireEvent.error(screen.getAllByAltText('Illustration for Atlantic Cod')[0])
    expect(screen.getByRole('status').textContent).toMatch(/illustration could not be loaded/)
    expect(screen.getByText('Description for torsk')).toBeTruthy()
    await userEvent.click(screen.getByText('Sources & illustration credits'))
    expect(screen.getByRole('link', { name: 'Fixture source' }).getAttribute('href')).toBe(
      'https://example.test/fish'
    )
  })
  it('keeps mobile browse collapsible and Escape closes the drawer before the dialog', async () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }))
    try {
      const { user, onClose } = setup()
      const toggle = screen.getByRole('button', { name: 'Browse Species' })
      expect(toggle.getAttribute('aria-expanded')).toBe('false')
      await user.click(toggle)
      expect(await screen.findByRole('list', { name: 'Fish species' })).toBeTruthy()
      await user.keyboard('{Escape}')
      expect(document.activeElement).toBe(toggle)
      expect(onClose).not.toHaveBeenCalled()
      await user.keyboard('{Escape}')
      expect(onClose).toHaveBeenCalledTimes(1)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
it('offers the fish name language on first use, then remembers it on remount', async () => {
  // A first visit starts with neither a stored choice nor a session fallback.
  vi.resetModules()
  const { FirstFishLanguage: FirstVisit } = await import('./FishNameLanguage')
  localStorage.removeItem('fiskekartan.fishNameLanguage')
  const user = userEvent.setup()
  const view = render(<FirstVisit />)
  await user.selectOptions(screen.getByLabelText('Fish Name Language'), 'sv')
  expect(screen.getByText(/may vary by region/)).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Continue' }))
  expect(localStorage.getItem('fiskekartan.fishNameLanguage')).toBe('sv')
  view.unmount()
  render(<FirstFishLanguage />)
  expect(screen.queryByRole('dialog')).toBeNull()
  act(() => saveFishLanguage('en'))
})
