import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import FishCompendium, { SEARCH_LIMIT, SEARCH_LIMIT_HINT } from './FishCompendium'
import { SpeciesContext } from './SpeciesContext'
import { ALL_SPECIES, fakeSpeciesBackend, PIKE } from './testing'

function setup(onClose = vi.fn(), initialSpeciesId?: number) {
  const backend = fakeSpeciesBackend()
  render(
    // No AuthProvider on purpose: the Fish Compendium must work signed out.
    <SpeciesContext.Provider value={backend}>
      <FishCompendium onClose={onClose} initialSpeciesId={initialSpeciesId} />
    </SpeciesContext.Provider>,
  )
  return { backend, onClose }
}

describe('FishCompendium', () => {
  it('lists all approved species signed out, filters by any name and opens a detail by id, then goes back', async () => {
    const user = userEvent.setup()
    setup()
    const list = await screen.findByRole('list', { name: 'Fish species' })
    expect(within(list).getAllByRole('button')).toHaveLength(ALL_SPECIES.length)

    await user.type(screen.getByLabelText('Search fish'), 'esox')
    await user.click(await screen.findByRole('button', { name: 'Northern pike' }))

    expect(await screen.findByRole('heading', { name: 'Northern pike' })).toBeTruthy()
    expect(screen.getByText('Esox lucius').tagName).toBe('I')
    expect(screen.getByText('Swedish name: Gädda')).toBeTruthy()
    expect(screen.getByText('Information coming later.')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Back to list' }))
    expect(await screen.findByRole('list', { name: 'Fish species' })).toBeTruthy()
  })

  it('shows a message when nothing matches', async () => {
    const user = userEvent.setup()
    setup()
    await user.type(await screen.findByLabelText('Search fish'), 'zzz')
    expect(await screen.findByText('No fish match your search.')).toBeTruthy()
  })

  it('uses the server search for a typed (mid-word) query and the full list for an empty one', async () => {
    const user = userEvent.setup()
    const { backend } = setup()
    await screen.findByRole('list', { name: 'Fish species' })
    await user.type(screen.getByLabelText('Search fish'), 'RING')
    const list = await screen.findByRole('list', { name: 'Fish species' })
    await waitFor(() => expect(within(list).getAllByRole('button')).toHaveLength(1))
    expect(backend.searchSpecies).toHaveBeenCalledTimes(1)
    expect(backend.searchSpecies).toHaveBeenCalledWith('RING')
    expect(screen.getByRole('button', { name: 'Öring' })).toBeTruthy()
    expect(screen.queryByText(SEARCH_LIMIT_HINT)).toBeNull()

    await user.clear(screen.getByLabelText('Search fish'))
    expect(within(screen.getByRole('list', { name: 'Fish species' })).getAllByRole('button')).toHaveLength(
      ALL_SPECIES.length,
    )
    expect(backend.searchSpecies).toHaveBeenCalledTimes(1)
    // Cleared query: the list shows the normal (English) names again.
    expect(screen.getByRole('button', { name: 'Brown trout' })).toBeTruthy()
  })

  it('shows the matched-language name in search results and opens the same species', async () => {
    const user = userEvent.setup()
    setup()
    await screen.findByRole('list', { name: 'Fish species' })
    const search = screen.getByLabelText('Search fish')

    await user.type(search, 'abb')
    const swedish = await screen.findByRole('button', { name: 'Abborre' })
    expect(swedish.textContent).toContain('Perca fluviatilis')

    await user.clear(search)
    await user.type(search, 'fluviatilis')
    const scientific = await screen.findByRole('button', { name: 'European perch' })
    expect(scientific.textContent).toContain('Perca fluviatilis')

    await user.clear(search)
    await user.type(search, 'abb')
    await user.click(await screen.findByRole('button', { name: 'Abborre' }))
    expect(await screen.findByRole('heading', { name: 'European perch' })).toBeTruthy()
  })

  it('shows a matched alias as the headline and opens that species', async () => {
    const user = userEvent.setup()
    setup()
    await screen.findByRole('list', { name: 'Fish species' })
    const search = screen.getByLabelText('Search fish')
    await user.type(search, 'gädda')
    expect(await screen.findByRole('button', { name: 'Gädda' })).toBeTruthy()
    const alias = await screen.findByRole('button', { name: 'Näbbgädda' })
    expect(alias.textContent).toContain('Belone belone')
    await user.click(alias)
    expect(await screen.findByRole('heading', { name: 'Garfish' })).toBeTruthy()
    expect(screen.getByText('Belone belone')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Back to list' }))
    await user.clear(await screen.findByLabelText('Search fish'))
    expect(screen.queryByRole('button', { name: 'Näbbgädda' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Garfish' })).toBeTruthy()
  })

  it('does not fold accents: "gadda" finds nothing', async () => {
    const user = userEvent.setup()
    setup()
    await user.type(await screen.findByLabelText('Search fish'), 'gadda')
    expect(await screen.findByText('No fish match your search.')).toBeTruthy()
  })

  it('shows a hint when the search returns exactly 10 matches', async () => {
    const user = userEvent.setup()
    const ten = Array.from({ length: SEARCH_LIMIT }, (_, i) => ({ ...PIKE, id: 50 + i, slug: `p${i}`, nameEn: `Fish ${i}` }))
    const backend = fakeSpeciesBackend({ searchSpecies: vi.fn(async () => ({ species: ten, error: null })) })
    render(
      <SpeciesContext.Provider value={backend}>
        <FishCompendium onClose={() => {}} />
      </SpeciesContext.Provider>,
    )
    await user.type(await screen.findByLabelText('Search fish'), 'fish')
    expect(await screen.findByText(SEARCH_LIMIT_HINT)).toBeTruthy()
    expect(SEARCH_LIMIT_HINT).toBe('Showing the first 10 matches. Type more to narrow the search.')
  })

  it('opens directly on a species detail and closes with Escape and the Close button', async () => {
    const user = userEvent.setup()
    const { backend, onClose } = setup(vi.fn(), PIKE.id)
    expect(await screen.findByRole('heading', { name: 'Northern pike' })).toBeTruthy()
    expect(backend.getSpecies).toHaveBeenCalledWith(PIKE.id)
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('shows an error when the list cannot be loaded', async () => {
    const backend = fakeSpeciesBackend({ listSpecies: vi.fn(async () => ({ species: null, error: { code: 'x' } })) })
    render(
      <SpeciesContext.Provider value={backend}>
        <FishCompendium onClose={() => {}} />
      </SpeciesContext.Provider>,
    )
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/couldn't be loaded/))
  })
})
