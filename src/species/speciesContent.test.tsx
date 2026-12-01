import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CatalogueReader } from './catalogue'
import { pike, sampleProfile } from './catalogue.fixtures.test-support'
import { isReviewMode } from './reviewMode'
import { SpeciesContext } from './SpeciesContext'
import { selectContentSource, useSpeciesContent } from './speciesContent'
import { fakeSpeciesBackend } from './testing'

vi.mock('./reviewMode', () => ({ isReviewMode: vi.fn(() => false) }))

const fetchMock = vi.fn()
beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockReset()
  vi.mocked(isReviewMode).mockReturnValue(false)
})
afterEach(() => vi.unstubAllGlobals())

const published = (): CatalogueReader => ({
  list: async () => [pike],
  profile: vi.fn(async (id: number) => (id === pike.species_id ? sampleProfile(pike) : null)),
})
const wrap = (reader?: CatalogueReader) =>
  function Wrapper({ children }: { children: ReactNode }) {
    return <SpeciesContext.Provider value={fakeSpeciesBackend({ catalogue: reader })}>{children}</SpeciesContext.Provider>
  }

describe('species content resolver', () => {
  it('normal mode reads backend.catalogue and returns the published facts subset without inventing any', async () => {
    const reader = published()
    const { result } = renderHook(() => useSpeciesContent(pike.species_id), { wrapper: wrap(reader) })
    expect(result.current.status).toBe('loading')
    await waitFor(() => expect(result.current.status).toBe('published'))
    const c = result.current
    if (c.status !== 'published') throw new Error('unreachable')
    expect(c.facts).toEqual({ size: '11–22 cm', habitat: null, diet: 'Diet for gadda', baits: [] })
    expect(c.illustration).toEqual({ url: '/compendium/images/' + 'a'.repeat(64) + '.webp', width: 100, height: 120 })
    expect(c.names.sv).toBe('Gädda')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('an unpublished species (profile null) or unknown id is unavailable and never reaches the review endpoint', async () => {
    const reader = published()
    const { result } = renderHook(() => useSpeciesContent(999), { wrapper: wrap(reader) })
    await waitFor(() => expect(result.current.status).toBe('unavailable'))
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('a failing read and a missing catalogue are unavailable', async () => {
    const failing: CatalogueReader = { list: async () => [], profile: async () => { throw new Error('x') } }
    const a = renderHook(() => useSpeciesContent(5), { wrapper: wrap(failing) })
    await waitFor(() => expect(a.result.current.status).toBe('unavailable'))
    const b = renderHook(() => useSpeciesContent(5), { wrapper: wrap(undefined) })
    expect(b.result.current.status).toBe('unavailable')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('review mode reads the explicit review reader and marks the content as review', async () => {
    vi.mocked(isReviewMode).mockReturnValue(true)
    const reader = published()
    fetchMock.mockResolvedValue({ status: 200, ok: true, json: async () => sampleProfile({ ...pike, species_id: 77 }) })
    const { result } = renderHook(() => useSpeciesContent(77), { wrapper: wrap(reader) })
    await waitFor(() => expect(result.current.status).toBe('review'))
    expect(fetchMock.mock.calls[0][0]).toBe('/__compendium_review/profile/77')
    expect(reader.profile).not.toHaveBeenCalled()
    const c = result.current
    expect(c.status === 'review' && c.illustration && c.illustration.url).toBe('/__compendium_review/compendium/images/' + 'a'.repeat(64) + '.webp')
  })

  it('selects the reader by mode only', () => {
    const reader = published()
    const backend = fakeSpeciesBackend({ catalogue: reader })
    expect(selectContentSource(false, backend)).toEqual({ mode: 'published', reader })
    expect(selectContentSource(true, backend).mode).toBe('review')
    expect(selectContentSource(true, backend).reader).not.toBe(reader)
  })

  it('caches per species and ignores a stale answer after the id changed', async () => {
    const reader = published()
    const { result, rerender } = renderHook(({ id }) => useSpeciesContent(id), {
      wrapper: wrap(reader),
      initialProps: { id: pike.species_id },
    })
    await waitFor(() => expect(result.current.status).toBe('published'))
    rerender({ id: 12345 })
    await waitFor(() => expect(result.current.status).toBe('unavailable'))
    rerender({ id: pike.species_id })
    expect(result.current.status).toBe('published')
    expect(reader.profile).toHaveBeenCalledTimes(2)
  })
})
