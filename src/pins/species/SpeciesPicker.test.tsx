import { act, fireEvent, render, screen } from '@testing-library/react'
import { useEffect, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SpeciesContext } from '../../species/SpeciesContext'
import { ALL_SPECIES, CHAR, fakeSpeciesBackend, GARFISH, PERCH, PIKE, TROUT } from '../../species/testing'
import type { Species, SpeciesBackend } from '../../supabase/backend'
import SpeciesPicker, {
  LIMIT_MESSAGE,
  MAX_SPECIES,
  MISSING_SPECIES_HELP,
  MORE_MATCHES_MESSAGE,
  NO_RESULTS_MESSAGE,
} from './SpeciesPicker'

let latest: number[] = []

function Harness({ backend, initial = [] }: { backend: SpeciesBackend; initial?: number[] }) {
  const [value, setValue] = useState<number[]>(initial)
  useEffect(() => {
    latest = value
  }, [value])
  return (
    <SpeciesContext.Provider value={backend}>
      <SpeciesPicker value={value} onChange={setValue} />
    </SpeciesContext.Provider>
  )
}

async function typeQuery(text: string) {
  fireEvent.change(screen.getByLabelText('Search fish species'), { target: { value: text } })
  await act(async () => {
    await vi.advanceTimersByTimeAsync(250)
  })
}

const chipNames = () =>
  Array.from(document.querySelectorAll('.species-picker__chips .fish-card__name')).map((n) => n.textContent)

beforeEach(() => {
  vi.useFakeTimers()
  latest = []
})
afterEach(() => vi.useRealTimers())

describe('SpeciesPicker', () => {
  it('searches through the backend after the debounce and adds a species by id', async () => {
    const backend = fakeSpeciesBackend()
    render(<Harness backend={backend} />)
    fireEvent.change(screen.getByLabelText('Search fish species'), { target: { value: 'abb' } })
    expect(backend.searchSpecies).not.toHaveBeenCalled()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250)
    })
    expect(backend.searchSpecies).toHaveBeenCalledWith('abb')
    // The result headline is the matched (Swedish) name; the scientific name stays underneath.
    const row = screen.getByRole('button', { name: 'Abborre' })
    expect(row.textContent).toContain('Perca fluviatilis')
    fireEvent.click(row)
    expect(latest).toEqual([PERCH.id])
    // The chip shows the normal display name.
    expect(chipNames()).toEqual(['European perch'])
  })

  it('shows the matched-language name as the headline and keeps the scientific name', async () => {
    render(<Harness backend={fakeSpeciesBackend()} />)
    await typeQuery('gädda')
    expect(screen.getByRole('button', { name: 'Gädda' }).textContent).toContain('Esox lucius')
    expect(screen.queryByRole('button', { name: 'Northern pike' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Gädda' }))
    expect(latest).toEqual([PIKE.id])
    expect((screen.getByLabelText('Search fish species') as HTMLInputElement).value).toBe('')
    expect(chipNames()).toEqual(['Northern pike'])
    // Searching again does not offer the chosen species a second time.
    await typeQuery('gädda')
    expect(screen.queryByRole('button', { name: 'Gädda' })).toBeNull()
    expect(latest).toEqual([PIKE.id])

    await typeQuery('fluviatilis')
    expect(screen.getByRole('button', { name: 'European perch' }).textContent).toContain('Perca fluviatilis')
  })

  it('shows a matched alias as the headline, adds that species by id and clears the query', async () => {
    render(<Harness backend={fakeSpeciesBackend()} />)
    await typeQuery('gädda')
    const alias = screen.getByRole('button', { name: 'Näbbgädda' })
    expect(alias.textContent).toContain('Belone belone')
    fireEvent.click(alias)
    expect(latest).toEqual([GARFISH.id])
    expect((screen.getByLabelText('Search fish species') as HTMLInputElement).value).toBe('')
    expect(chipNames()).toEqual(['Garfish'])
    // Not offered a second time.
    await typeQuery('gädda')
    expect(screen.queryByRole('button', { name: 'Näbbgädda' })).toBeNull()
    expect(latest).toEqual([GARFISH.id])
  })
  it('does not offer species that are already selected (no duplicates)', async () => {
    render(<Harness backend={fakeSpeciesBackend()} initial={[PERCH.id]} />)
    await typeQuery('abb')
    expect(screen.queryByRole('button', { name: 'Abborre' })).toBeNull()
    expect(screen.getByText(NO_RESULTS_MESSAGE)).toBeTruthy()
  })

  it('removes and reorders species', async () => {
    render(<Harness backend={fakeSpeciesBackend()} initial={[PERCH.id, PIKE.id, TROUT.id]} />)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })
    fireEvent.click(screen.getByRole('button', { name: 'Move Brown trout earlier' }))
    expect(latest).toEqual([PERCH.id, TROUT.id, PIKE.id])
    fireEvent.click(screen.getByRole('button', { name: 'Move European perch later' }))
    expect(latest).toEqual([TROUT.id, PERCH.id, PIKE.id])
    expect((screen.getByRole('button', { name: 'Move Brown trout earlier' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Remove European perch' }))
    expect(latest).toEqual([TROUT.id, PIKE.id])
  })

  it('stops at 15 species with a clear message', async () => {
    const ids = Array.from({ length: MAX_SPECIES - 1 }, (_, i) => 100 + i)
    const extra: Species[] = [...ids, CHAR.id].map((id) => ({ ...CHAR, id, nameEn: `Fish ${id}`, slug: `f${id}` }))
    const backend = fakeSpeciesBackend({
      getSpecies: vi.fn(async (id: number) => ({ species: extra.find((s) => s.id === id) ?? null, error: null })),
      searchSpecies: vi.fn(async () => ({ species: [extra[extra.length - 1]], error: null })),
    })
    render(<Harness backend={backend} initial={ids} />)
    await typeQuery('fish')
    expect(screen.queryByText(LIMIT_MESSAGE)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: `Fish ${CHAR.id}` }))
    expect(latest).toHaveLength(15)
    expect(screen.getByText(LIMIT_MESSAGE)).toBeTruthy()
    expect((screen.getByLabelText('Search fish species') as HTMLInputElement).disabled).toBe(true)
  })

  it('ignores a late response for an older query', async () => {
    const resolvers: Array<(value: { species: Species[]; error: null }) => void> = []
    const backend = fakeSpeciesBackend({
      searchSpecies: vi.fn(
        () => new Promise<{ species: Species[]; error: null }>((resolve) => resolvers.push(resolve)),
      ),
    })
    render(<Harness backend={backend} />)
    await typeQuery('abb')
    await typeQuery('gad')
    expect(resolvers).toHaveLength(2)
    await act(async () => resolvers[1]({ species: [PIKE], error: null }))
    await act(async () => resolvers[0]({ species: [PERCH], error: null }))
    expect(screen.getByRole('button', { name: 'Northern pike' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'European perch' })).toBeNull()
  })

  it.each([
    ['Swedish name', 'abborre', 'Abborre'],
    ['English name', 'european', 'European perch'],
  ])('clears the query and shows no "no matches" message after choosing (%s query)', async (_label, text, name) => {
    const backend = fakeSpeciesBackend()
    render(<Harness backend={backend} />)
    await typeQuery(text)
    fireEvent.click(screen.getByRole('button', { name }))
    const input = screen.getByLabelText('Search fish species') as HTMLInputElement
    expect(input.value).toBe('')
    expect(screen.queryByText(NO_RESULTS_MESSAGE)).toBeNull()
    expect(screen.queryByRole('list', { name: 'Matching species' })).toBeNull()
    expect(document.activeElement).toBe(input)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500)
    })
    expect(screen.queryByText(NO_RESULTS_MESSAGE)).toBeNull()
    expect(latest).toEqual([PERCH.id])
    expect(chipNames()).toEqual(['European perch'])
  })

  it('does not search again or add a duplicate after choosing a species', async () => {
    const backend = fakeSpeciesBackend()
    render(<Harness backend={backend} />)
    await typeQuery('abb')
    fireEvent.click(screen.getByRole('button', { name: 'Abborre' }))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500)
    })
    expect(backend.searchSpecies).toHaveBeenCalledTimes(1)
    // The same query again no longer offers the chosen species.
    await typeQuery('abb')
    expect(screen.queryByRole('button', { name: 'Abborre' })).toBeNull()
    expect(latest).toEqual([PERCH.id])
    expect(chipNames()).toEqual(['European perch'])
  })

  it('shows an error state and an unavailable state', async () => {
    const failing = fakeSpeciesBackend({
      searchSpecies: vi.fn(async () => ({ species: null, error: { code: 'x' } })),
    })
    const { unmount } = render(<Harness backend={failing} />)
    await typeQuery('abb')
    expect(screen.getByText(/search didn't work/i)).toBeTruthy()
    unmount()
    render(
      <SpeciesContext.Provider value={null}>
        <SpeciesPicker value={[]} onChange={() => {}} />
      </SpeciesContext.Provider>,
    )
    expect(screen.getByText(/not available/i)).toBeTruthy()
  })

  describe('with a register of 100 species', () => {
    const register: Species[] = Array.from({ length: 100 }, (_, i) => {
      const n = i + 1
      return {
        id: n,
        slug: `art${n}`,
        scientificName: `Genus sp${n}x`,
        nameEn: `Fish ${n}`,
        nameSv: `Fisk ${n}`,
      }
    })
    // Species 77 also has a Swedish alias.
    const aliases: Record<number, string> = { 77: 'storfångst' }
    const hits = (q: string): Species[] => {
      const t = q.normalize('NFC').toLowerCase()
      const out: Species[] = []
      for (const s of register) {
        const cands: Array<[string, string, string | null]> = [
          ['en', s.nameEn, s.nameEn],
          ['sv', s.nameSv, s.nameSv],
          ...(aliases[s.id] ? ([['sv', aliases[s.id], aliases[s.id]]] as Array<[string, string, string | null]>) : []),
          ['sci', s.scientificName, null],
        ]
        const hit = cands.find(([, text]) => text.toLowerCase().includes(t))
        if (hit) out.push({ ...s, matchedLang: hit[0], matchedName: hit[2] })
      }
      return out.slice(0, 10)
    }
    const backend100 = () =>
      fakeSpeciesBackend({
        searchSpecies: vi.fn(async (q: string) => ({ species: hits(q), error: null })),
        getSpecies: vi.fn(async (id: number) => ({ species: register.find((s) => s.id === id) ?? null, error: null })),
      })

    it('finds species above id 27 by Swedish name, English name, alias and scientific name', async () => {
      render(<Harness backend={backend100()} />)
      await typeQuery('fisk 99')
      expect(screen.getByRole('button', { name: 'Fisk 99' }).textContent).toContain('Genus sp99x')
      await typeQuery('fish 88')
      expect(screen.getByRole('button', { name: 'Fish 88' })).toBeTruthy()
      await typeQuery('storf')
      expect(screen.getByRole('button', { name: 'Storfångst' }).textContent).toContain('Genus sp77x')
      await typeQuery('sp100x')
      // Scientific-name match: the normal display name is the headline.
      expect(screen.getByRole('button', { name: 'Fish 100' }).textContent).toContain('Genus sp100x')
      fireEvent.click(screen.getByRole('button', { name: 'Fish 100' }))
      expect(latest).toEqual([100])
    })

    it('says when only the first 10 matches are shown, and not otherwise', async () => {
      render(<Harness backend={backend100()} />)
      await typeQuery('fish')
      expect(screen.getAllByRole('button', { name: /^Fish \d+$/ })).toHaveLength(10)
      expect(screen.getByText(MORE_MATCHES_MESSAGE)).toBeTruthy()
      await typeQuery('fish 99')
      expect(screen.queryByText(MORE_MATCHES_MESSAGE)).toBeNull()
    })

    it('shows the missing-species help and offers no way to create a species', async () => {
      render(<Harness backend={backend100()} />)
      expect(screen.getByText(MISSING_SPECIES_HELP)).toBeTruthy()
      await typeQuery('nonexistent')
      expect(screen.getByText(NO_RESULTS_MESSAGE)).toBeTruthy()
      expect(screen.getByText(MISSING_SPECIES_HELP)).toBeTruthy()
      expect(screen.queryByRole('button', { name: /add|create/i })).toBeNull()
    })

    it('adds 15 species with no duplicates, then stops with the limit message', async () => {
      render(<Harness backend={backend100()} />)
      for (let n = 40; n < 55; n++) {
        await typeQuery(`fish ${n}`)
        fireEvent.click(screen.getByRole('button', { name: `Fish ${n}` }))
      }
      expect(latest).toEqual(Array.from({ length: 15 }, (_, i) => 40 + i))
      expect(screen.getByText(LIMIT_MESSAGE)).toBeTruthy()
      expect((screen.getByLabelText('Search fish species') as HTMLInputElement).disabled).toBe(true)
    })

    it('keeps the order of ids above 27 and labels the reorder buttons', async () => {
      render(<Harness backend={backend100()} initial={[90, 31, 64]} />)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0)
      })
      expect(chipNames()).toEqual(['Fish 90', 'Fish 31', 'Fish 64'])
      fireEvent.click(screen.getByRole('button', { name: 'Move Fish 64 earlier' }))
      expect(latest).toEqual([90, 64, 31])
      fireEvent.click(screen.getByRole('button', { name: 'Move Fish 90 later' }))
      expect(latest).toEqual([64, 90, 31])
      expect(chipNames()).toEqual(['Fish 64', 'Fish 90', 'Fish 31'])
    })
  })

  it('keeps species names for ids it did not search for', async () => {
    const backend = fakeSpeciesBackend()
    render(<Harness backend={backend} initial={ALL_SPECIES.slice(0, 1).map((s) => s.id)} />)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(backend.getSpecies).toHaveBeenCalledWith(CHAR.id)
    expect(chipNames()).toEqual(['Arctic char'])
  })
})
