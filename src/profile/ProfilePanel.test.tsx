import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import AuthProvider from '../auth/AuthProvider'
import { FLOTET_V1 } from '../pin-design/defaults'
import OwnPinsProvider from '../pins/OwnPinsProvider'
import { FavouritesContext } from '../pins/favourites/FavouritesContext'
import { PinPopupContext } from '../pins/popup/PinPopupContext'
import type { AuthBackend, AuthUser, OwnPin, PinsBackend, ProfileBackend, ProfilePin } from '../supabase/backend'
import { ProfileBackendContext } from './ProfileBackendContext'
import ProfileHost from './ProfileHost'
import ProfileNavigationProvider from './ProfileNavigationProvider'
import { useProfileNavigation } from './ProfileNavigationContext'
import ProfilePanel from './ProfilePanel'
import { PUBLISHED_PAGE_SIZE } from './useProfileData'

const slot = vi.hoisted(() => ({ mounted: 0, unmounted: 0 }))
vi.mock('../pins/popup/PinSlot3D', async () => {
  const React = await import('react')
  return {
    default: function MockSlot() {
      React.useEffect(() => {
        slot.mounted++
        return () => {
          slot.unmounted++
        }
      }, [])
      return <div data-testid="pin-3d" />
    },
  }
})
vi.mock('../pin-creator/PinCreator', () => ({ default: () => <div data-testid="pin-creator" /> }))

const ANN: AuthUser = { id: 'ann', email: 'ann@example.test' }

const pub = (id: string, n: number): ProfilePin => ({
  id,
  name: `Spot ${id}`,
  latitude: 1,
  longitude: 2,
  createdAt: 'c',
  publishedAt: `2026-01-01T00:00:${String(n).padStart(2, '0')}Z`,
  popularity: n,
})
const own = (id: string, over: Partial<OwnPin> = {}): OwnPin => ({
  id,
  name: `Own ${id}`,
  latitude: 1,
  longitude: 2,
  permitRequired: 'no',
  visibility: 'private',
  pinType: 'normal',
  createdAt: `2026-02-01T00:00:0${id.length}Z`,
  ...over,
})

function fakeProfile(over: Partial<ProfileBackend> = {}): ProfileBackend {
  return {
    getPublicProfileByUsername: vi.fn(),
    getPublicProfileById: vi.fn(async (id: string) => ({ profile: { userId: id, username: 'Bob', design: FLOTET_V1 as unknown }, error: null })),
    getProfileFavoriteTotal: vi.fn(async () => ({ total: 12, error: null })),
    listProfilePins: vi.fn(async (_u: string, sort: string) => ({
      pins: sort === 'popular' ? [pub('t1', 9)] : [pub('p1', 1)],
      error: null,
    })),
    listProfileImages: vi.fn(async () => ({ images: [], error: null })),
    listOwnImages: vi.fn(async () => ({ images: [], error: null })),
    ...over,
  }
}

function setup(user: AuthUser | null, backend: ProfileBackend, ownPins: OwnPin[] = []) {
  const auth: AuthBackend = {
    getSession: vi.fn(async () => user),
    onAuthStateChange: vi.fn(() => () => {}),
    signUp: vi.fn(),
    signIn: vi.fn(),
    signOut: vi.fn(async () => ({ error: null })),
    loadOwnUsername: vi.fn(async () => 'Ann'),
  }
  const pins: PinsBackend = {
    createPin: vi.fn(),
    listOwnPins: vi.fn(async () => ({ pins: ownPins, error: null })),
    setPinVisibility: vi.fn(),
  }
  const openPinPopup = vi.fn()
  const wrap = (children: ReactNode) => (
    <AuthProvider backend={auth}>
      <OwnPinsProvider backend={pins}>
        <ProfileBackendContext.Provider value={backend}>
          <PinPopupContext.Provider value={{ openPinPopup, closePinPopup: vi.fn(), openPinId: null }}>
            <ProfileNavigationProvider viewAvailable>{children}</ProfileNavigationProvider>
          </PinPopupContext.Provider>
        </ProfileBackendContext.Provider>
      </OwnPinsProvider>
    </AuthProvider>
  )
  return { wrap, openPinPopup }
}

const BOB = { userId: 'bob' }

describe('ProfilePanel', () => {
  it('own profile: filter, Edit Pin Design, Sign out and a shortcut to the private favourites list', async () => {
    const { wrap } = setup(ANN, fakeProfile(), [
      own('a', { visibility: 'private' }),
      own('bb', { visibility: 'public', publishedAt: '2026-01-02T00:00:00Z' }),
    ])
    const openList = vi.fn()
    render(wrap(<FavouritesContext.Provider value={{ backend: null, listOpen: false, openList, closeList: vi.fn(), notify: vi.fn() }}>
      <ProfilePanel target="self" onClose={vi.fn()} onBack={vi.fn()} />
    </FavouritesContext.Provider>))
    expect(await screen.findByRole('button', { name: 'Edit Pin Design' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Open my favourites' }))
    expect(openList).toHaveBeenCalledOnce()
    await waitFor(() => expect(screen.getByTestId('profile-favourites').textContent).toContain('12'))

    fireEvent.click(screen.getByRole('button', { name: /Show more/ }))
    const list = screen.getByTestId('profile-list')
    await waitFor(() => expect(within(list).getAllByRole('button')).toHaveLength(2))
    fireEvent.click(screen.getByRole('button', { name: 'Private' }))
    expect(within(list).getAllByRole('button')).toHaveLength(1)
    expect(within(list).getByText('Own a')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Edit Pin Design' }))
    expect(screen.getByTestId('pin-creator')).toBeTruthy()
  })

  it("guest opens another user's profile by id: public data only, no filter, no favourites, no own controls", async () => {
    const backend = fakeProfile()
    const { wrap } = setup(null, backend)
    render(wrap(<ProfilePanel target={BOB} onClose={vi.fn()} onBack={vi.fn()} />))
    expect(await screen.findByRole('heading', { name: 'Bob' })).toBeTruthy()
    expect(backend.getPublicProfileById).toHaveBeenCalledWith('bob')
    await waitFor(() => expect(screen.getByTestId('profile-favourites').textContent).toContain('12'))
    fireEvent.click(screen.getByRole('button', { name: /Show more/ }))
    await waitFor(() => expect(within(screen.getByTestId('profile-list')).getAllByRole('button')).toHaveLength(1))
    expect(screen.queryByRole('group', { name: 'Show spots' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Edit Pin Design' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull()
    expect(screen.queryByText('My favourites')).toBeNull()
  })

  it('top three: fewer than three leaves non-clickable placeholders; a card click opens the popup with its id', async () => {
    const { wrap, openPinPopup } = setup(null, fakeProfile())
    render(wrap(<ProfilePanel target={BOB} onClose={vi.fn()} onBack={vi.fn()} />))
    const card = await screen.findByRole('button', { name: /Spot t1/ })
    const top = screen.getByTestId('profile-top')
    expect(within(top).getAllByRole('button')).toHaveLength(1)
    const slots = screen.getAllByTestId('profile-empty-slot')
    expect(slots).toHaveLength(2)
    slots.forEach((s) => fireEvent.click(s))
    expect(openPinPopup).not.toHaveBeenCalled()
    fireEvent.click(card)
    expect(openPinPopup).toHaveBeenCalledWith('t1', undefined)
  })

  it('others: the expanded list loads more with the keyset of the last pin', async () => {
    const page = Array.from({ length: PUBLISHED_PAGE_SIZE }, (_, i) => pub(`p${i}`, i))
    const listProfilePins = vi.fn(async (_u: string, sort: string, p: { afterPinId?: string | null }) => ({
      pins: sort === 'popular' ? [] : p.afterPinId ? [pub('last', 40)] : page,
      error: null,
    }))
    const { wrap } = setup(null, fakeProfile({ listProfilePins }))
    render(wrap(<ProfilePanel target={BOB} onClose={vi.fn()} onBack={vi.fn()} />))
    fireEvent.click(await screen.findByRole('button', { name: /Show more/ }))
    const more = await screen.findByRole('button', { name: 'Load more' })
    fireEvent.click(more)
    await waitFor(() => expect(within(screen.getByTestId('profile-list')).getAllByRole('button')).toHaveLength(PUBLISHED_PAGE_SIZE + 1))
    expect(listProfilePins).toHaveBeenCalledWith('bob', 'published', expect.objectContaining({ afterPinId: `p${PUBLISHED_PAGE_SIZE - 1}` }))
  })

  it('own: the list reveals six at a time, oldest first', async () => {
    const pins = Array.from({ length: 8 }, (_, i) => own(`x${i}`, { visibility: 'public', publishedAt: `2026-01-0${i + 1}T00:00:00Z` }))
    const { wrap } = setup(ANN, fakeProfile(), [...pins].reverse())
    render(wrap(<ProfilePanel target="self" onClose={vi.fn()} onBack={vi.fn()} />))
    fireEvent.click(await screen.findByRole('button', { name: /Show more/ }))
    const list = screen.getByTestId('profile-list')
    await waitFor(() => expect(within(list).getAllByRole('button')).toHaveLength(6))
    expect(within(list).getAllByRole('button')[0].textContent).toContain('Own x0')
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    expect(within(list).getAllByRole('button')).toHaveLength(8)
  })

  it('navigation: opens by id, back closes it and the 3D pin is disposed', async () => {
    slot.mounted = 0
    slot.unmounted = 0
    function Opener() {
      const nav = useProfileNavigation()
      return <button onClick={() => nav.openProfile('bob', null)}>open</button>
    }
    const { wrap } = setup(null, fakeProfile())
    render(
      wrap(
        <>
          <Opener />
          <ProfileHost />
        </>,
      ),
    )
    fireEvent.click(screen.getByText('open'))
    expect(await screen.findByRole('heading', { name: 'Bob' })).toBeTruthy()
    await waitFor(() => expect(slot.mounted).toBe(1))
    act(() => screen.getByRole('button', { name: 'Back' }).click())
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(slot.unmounted).toBe(1)
  })
})
