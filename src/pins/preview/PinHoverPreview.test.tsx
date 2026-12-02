import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resolveSpeciesContent } from '../../species/speciesContent'
import { SpeciesContext } from '../../species/SpeciesContext'
import { fakeSpeciesBackend } from '../../species/testing'
import type { CatalogueReader } from '../../species/catalogue'
import { pike, sampleProfile } from '../../species/catalogue.fixtures.test-support'
import type { PinDetails, PinPopupBackend, Species } from '../../supabase/backend'
import { PinPopupBackendContext } from '../popup/PinPopupContext'
import HoverRow from './HoverRow'
import PinHoverPreview from './PinHoverPreview'
import { shortDescription } from './shortDescription'
import { placeBeside } from './placeBeside'
import { usePinHoverData } from './usePinHoverData'

const fish = (n: number): Species[] => Array.from({ length: n }, (_, i) => ({
  id: i + 1, slug: 'f' + i, scientificName: 'Sci ' + i, nameEn: 'Fish ' + (i + 1), nameSv: 'Fisk ' + (i + 1),
}))
const details = (over: Partial<PinDetails> = {}): PinDetails => ({
  id: 'p', name: 'Bay', description: 'A calm bay.', permitRequired: 'no', permitInfo: null, visibility: 'public',
  pinType: 'normal', latitude: 1, longitude: 2, updatedAt: 'x', ...over,
})
function popupBackend(pin: PinDetails | null | (() => Promise<PinDetails | null>)) {
  return {
    getPinDetails: vi.fn(async () => ({ pin: typeof pin === 'function' ? await pin() : pin, error: null })),
    getPrivateNote: vi.fn(async () => ({ note: 'SECRET NOTE', error: null })),
  } as unknown as PinPopupBackend & { getPrivateNote: ReturnType<typeof vi.fn> }
}
function wrap(popup: PinPopupBackend, species: Species[], catalogue?: CatalogueReader) {
  const backend = fakeSpeciesBackend({ listPinSpecies: vi.fn(async () => ({ species, error: null })), ...(catalogue ? { catalogue } : {}) })
  return (ui: React.ReactNode) => <SpeciesContext.Provider value={backend}>
    <PinPopupBackendContext.Provider value={popup}>{ui}</PinPopupBackendContext.Provider>
  </SpeciesContext.Provider>
}
function Probe({ id = 'p', isOwn = false }: { id?: string; isOwn?: boolean }) {
  const data = usePinHoverData(id, { isOwn })
  return <PinHoverPreview name="Bay" species={data.species} description={data.description} />
}
const species = () => screen.queryByRole('list', { name: 'Fish species' })

describe('PinHoverPreview content', () => {
  it('shows the first three species in saved order with illustrations, and +2 more for five', async () => {
    const profile = vi.fn(async (id: number) => {
      const p = sampleProfile(pike)
      return { ...p, species_id: id, artwork: { ...p.artwork, desktop: { ...p.artwork.desktop, path: 'compendium/images/' + String(id).repeat(64) + '.webp' }, subjectBand: [0.2, 0.6] as [number, number] } }
    })
    const popup = popupBackend(details())
    // Saved order is deliberately not alphabetical.
    const saved = fish(5).reverse()
    // Warm the shared resolver cache so the first render already has the illustrations (a resolver that settles between render and effect would otherwise stay on the silhouette).
    const reader: CatalogueReader = { list: async () => [], profile }
    await Promise.all([3, 4, 5].map(id => resolveSpeciesContent({ mode: 'published', reader }, id)!.promise))
    render(wrap(popup, saved, reader)(<Probe />))
    const list = await screen.findByRole('list', { name: 'Fish species' })
    expect(within(list).getAllByRole('listitem').map(li => li.textContent)).toEqual(['Fish 5', 'Fish 4', 'Fish 3'])
    const img = await within(list).findByAltText('Fish 5')
    expect(img.getAttribute('src')).toContain('5'.repeat(64))
    expect(screen.getByText('+2 more')).toBeTruthy()
    // Layout contract: a three-column grid of stacked cards whose names never break inside a word.
    expect(list.className).toContain('pin-hover__species')
    const cards = list.querySelectorAll('.fish-card--stacked')
    expect(cards).toHaveLength(3)
    for (const card of cards) {
      const name = card.querySelector('.fish-card__name')!
      expect(name.className).toContain('fish-card__name--nobreak')
    }
  })

  it('has no "more" label for exactly three species and nothing interactive', async () => {
    render(wrap(popupBackend(details()), fish(3))(<Probe />))
    await screen.findByRole('list', { name: 'Fish species' })
    expect(screen.queryByText(/more$/)).toBeNull()
    expect(screen.queryAllByRole('button')).toHaveLength(0)
    expect(screen.queryAllByRole('link')).toHaveLength(0)
    fireEvent.click(screen.getByText('Fish 1'))
    expect(screen.queryAllByRole('button')).toHaveLength(0)
  })

  it('truncates the description', async () => {
    const long = 'word '.repeat(80)
    render(wrap(popupBackend(details({ description: long })), [])(<Probe />))
    const text = (await screen.findByText(/^word/)).textContent!
    expect(text.length).toBeLessThanOrEqual(121)
    expect(text.endsWith('…')).toBe(true)
    expect(shortDescription('short')).toBe('short')
  })

  it('never requests or shows the private note, also for the owner', async () => {
    const popup = popupBackend(details({ visibility: 'private' }))
    render(wrap(popup, fish(1))(<Probe isOwn />))
    await screen.findByText('A calm bay.')
    expect(popup.getPrivateNote).not.toHaveBeenCalled()
    expect(screen.queryByText('SECRET NOTE')).toBeNull()
  })

  it('gives a non-owner no description or species for a private pin', async () => {
    render(wrap(popupBackend(details({ visibility: 'private' })), fish(2))(<Probe isOwn={false} />))
    await act(async () => {})
    expect(screen.queryByText('A calm bay.')).toBeNull()
    expect(species()).toBeNull()
  })

  it('ignores a late response for a pin that is no longer shown', async () => {
    let release: (pin: PinDetails) => void = () => {}
    const slow = new Promise<PinDetails | null>(resolve => { release = resolve })
    const popup = {
      getPinDetails: vi.fn(async (id: string) => ({ pin: id === 'a' ? await slow : details({ id: 'b', description: 'Second' }), error: null })),
    } as unknown as PinPopupBackend
    const view = render(wrap(popup, [])(<Probe id="a" />))
    view.rerender(wrap(popup, [])(<Probe id="b" />))
    await screen.findByText('Second')
    await act(async () => { release(details({ id: 'a', description: 'First, late' })) })
    expect(screen.queryByText('First, late')).toBeNull()
    expect(screen.getByText('Second')).toBeTruthy()
  })
})

describe('placeBeside', () => {
  const view = { width: 1000, height: 700 }
  it('places right when it fits, flips left near the right edge, and moves up near the bottom', () => {
    const card = { width: 288, height: 200 }
    expect(placeBeside({ left: 100, right: 200, top: 50, bottom: 90 }, card, view)).toMatchObject({ side: 'right', left: 208, top: 50 })
    expect(placeBeside({ left: 800, right: 950, top: 50, bottom: 90 }, card, view)).toMatchObject({ side: 'left', left: 504 })
    const low = placeBeside({ left: 100, right: 200, top: 650, bottom: 690 }, card, view)
    expect(low.top).toBe(490)
    expect(placeBeside({ left: 100, right: 200, top: -30, bottom: 10 }, card, view).top).toBe(8)
  })
})

describe('HoverRow', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })
  const mount = (isOwn = false) => render(wrap(popupBackend(details()), fish(4))(
    <ul className="zone-panel__spots" data-testid="list">
      <HoverRow pin={{ id: 'p', name: 'Bay', isOwn, visibility: 'public' }}><button>Bay</button></HoverRow>
    </ul>,
  ))
  const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

  it('waits for the delay, survives a quick leave and re-enter, and hides after the grace', async () => {
    mount()
    const row = screen.getByRole('button', { name: 'Bay' }).closest('li')!
    fireEvent.pointerEnter(row)
    await advance(100)
    expect(screen.queryByRole('tooltip')).toBeNull()
    fireEvent.pointerLeave(row)
    await advance(300)
    expect(screen.queryByRole('tooltip')).toBeNull() // fast in/out never shows
    fireEvent.pointerEnter(row)
    await advance(260)
    expect(screen.getByRole('tooltip', { name: 'Fishing spot preview' })).toBeTruthy()
    fireEvent.pointerLeave(row)
    await advance(50)
    fireEvent.pointerEnter(row)
    await advance(200)
    expect(screen.getByRole('tooltip')).toBeTruthy() // no flicker within the grace period
    fireEvent.pointerLeave(row)
    await advance(150)
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('renders the shared component in a portal, placed left near the right screen edge, and hides on scroll', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 1000, configurable: true })
    Object.defineProperty(window, 'innerHeight', { value: 700, configurable: true })
    mount()
    const row = screen.getByRole('button', { name: 'Bay' }).closest('li')!
    row.getBoundingClientRect = () => ({ left: 850, right: 980, top: 100, bottom: 140, width: 130, height: 40, x: 850, y: 100, toJSON() {} })
    fireEvent.pointerEnter(row)
    await advance(260)
    const card = screen.getByRole('tooltip')
    expect(screen.getByTestId('list').contains(card)).toBe(false)
    expect(card.parentElement).toBe(document.body)
    expect(card.querySelector('.pin-hover')).not.toBeNull()
    expect(parseFloat(card.style.left)).toBe(850 - 8 - 336)
    expect(card.style.visibility).toBe('visible')
    expect(within(card).getByText('A calm bay.')).toBeTruthy()
    fireEvent.scroll(screen.getByTestId('list'))
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('does not preview on touch', async () => {
    mount()
    const row = screen.getByRole('button', { name: 'Bay' }).closest('li')!
    const touch = (type: string) => {
      const event = new Event(type, { bubbles: true })
      Object.defineProperty(event, 'pointerType', { value: 'touch' })
      row.dispatchEvent(event)
    }
    act(() => { touch('pointerover'); touch('pointerenter') })
    await advance(500)
    expect(screen.queryByRole('tooltip')).toBeNull()
  })
})
