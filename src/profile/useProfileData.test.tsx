import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import AuthProvider from '../auth/AuthProvider'
import { FLOTET_V1 } from '../pin-design/defaults'
import OwnPinsProvider from '../pins/OwnPinsProvider'
import type { AuthBackend, AuthUser, OwnPin, PinsBackend, ProfileBackend, ProfileImage, ProfilePin } from '../supabase/backend'
import { PUBLISHED_PAGE_SIZE, useProfileData } from './useProfileData'
import type { ProfileTarget } from './ProfileNavigationContext'

const ANN: AuthUser = { id: 'ann', email: 'ann@example.test' }

const pin = (id: string, n = 0): ProfilePin => ({
  id,
  name: id,
  latitude: 1,
  longitude: 2,
  createdAt: 'c',
  publishedAt: `2026-01-01T00:00:${String(n).padStart(2, '0')}Z`,
  popularity: n,
})
const image = (pinId: string, sortOrder: number): ProfileImage => ({
  imageId: `${pinId}-${sortOrder}`,
  pinId,
  pinName: pinId,
  sortOrder,
  storagePath: `${pinId}/${sortOrder}.webp`,
  url: 'https://x',
})
const own = (id: string, over: Partial<OwnPin> = {}): OwnPin => ({
  id,
  name: id,
  latitude: 1,
  longitude: 2,
  permitRequired: 'no',
  visibility: 'private',
  pinType: 'normal',
  createdAt: '2026-01-01T00:00:00Z',
  ...over,
})

function fakeProfile(over: Partial<ProfileBackend> = {}): ProfileBackend {
  return {
    getPublicProfileByUsername: vi.fn(async () => ({ profile: null, error: null })),
    getPublicProfileById: vi.fn(async () => ({
      profile: { userId: 'bob', username: 'Bob', design: FLOTET_V1 as unknown },
      error: null,
    })),
    getProfileFavoriteTotal: vi.fn(async () => ({ total: 12, error: null })),
    listProfilePins: vi.fn(async (_u: string, sort: string) => ({
      pins: sort === 'popular' ? [pin('t1', 9), pin('t2', 8), pin('t3', 7)] : [pin('p1', 1)],
      error: null,
    })),
    listProfileImages: vi.fn(async () => ({ images: [image('p1', 0)], error: null })),
    listOwnImages: vi.fn(async () => ({ images: [image('o1', 0)], error: null })),
    ...over,
  }
}

function harness(user: AuthUser | null, ownPins: OwnPin[] = []) {
  let listener: ((u: AuthUser | null) => void) | null = null
  const auth: AuthBackend = {
    getSession: vi.fn(async () => user),
    onAuthStateChange: vi.fn((cb) => {
      listener = cb
      return () => {}
    }),
    signUp: vi.fn(),
    signIn: vi.fn(),
    signOut: vi.fn(),
    loadOwnUsername: vi.fn(async () => 'Ann'),
  }
  const pins: PinsBackend = {
    createPin: vi.fn(),
    listOwnPins: vi.fn(async () => ({ pins: ownPins, error: null })),
    setPinVisibility: vi.fn(),
  }
  const wrapper = ({ children }: { children: ReactNode }) => (
    <AuthProvider backend={auth}>
      <OwnPinsProvider backend={pins}>{children}</OwnPinsProvider>
    </AuthProvider>
  )
  return { wrapper, emit: (u: AuthUser | null) => act(() => listener?.(u)) }
}

const BOB: ProfileTarget = { userId: 'bob', username: 'Bob' }

describe('useProfileData', () => {
  it('another user: loads identity, favourite total, top three and public lists; no own-only data', async () => {
    const backend = fakeProfile()
    const { wrapper } = harness(ANN, [own('x'), own('c', { pinType: 'favorite' })])
    const { result } = renderHook(() => useProfileData(BOB, backend), { wrapper })
    await waitFor(() => expect(result.current.topPins).toHaveLength(3))
    await waitFor(() => expect(result.current.published.items).toHaveLength(1))
    await waitFor(() => expect(result.current.images.items).toHaveLength(1))
    expect(backend.listProfilePins).toHaveBeenCalledWith('bob', 'popular', { limit: 3 })
    expect(result.current).toMatchObject({
      status: 'ready',
      isOwn: false,
      canSeePrivatePins: false,
      canSeeFavourites: false,
      canEditProfile: false,
      username: 'Bob',
      favouriteTotal: 12,
      ownPins: [],
      favourites: [],
    })
    expect(result.current.design).toEqual(FLOTET_V1)
    expect(backend.listOwnImages).not.toHaveBeenCalled()
  })

  it('guest: only public data and public images', async () => {
    const backend = fakeProfile()
    const { wrapper } = harness(null)
    const { result } = renderHook(() => useProfileData(BOB, backend), { wrapper })
    await waitFor(() => expect(result.current.images.items).toHaveLength(1))
    expect(result.current.isOwn).toBe(false)
    expect(backend.listOwnImages).not.toHaveBeenCalled()
  })

  it('reports missing when the username does not belong to the id', async () => {
    const backend = fakeProfile({
      getPublicProfileById: vi.fn(async () => ({ profile: { userId: 'someone-else', username: 'Bob', design: null }, error: null })),
    })
    const { wrapper } = harness(null)
    const { result } = renderHook(() => useProfileData(BOB, backend), { wrapper })
    await waitFor(() => expect(result.current.status).toBe('missing'))
  })

  it('own profile: own images, filter and favourites (copies and self-favourites)', async () => {
    const backend = fakeProfile()
    const { wrapper } = harness(ANN, [
      own('priv'),
      own('pub', { visibility: 'public' }),
      own('copy', { pinType: 'favorite' }),
      own('self-fav', { visibility: 'public', isFavorite: true }),
    ])
    const { result } = renderHook(() => useProfileData('self', backend), { wrapper })
    await waitFor(() => expect(result.current.ownPins).toHaveLength(3))
    expect(result.current).toMatchObject({ isOwn: true, canSeePrivatePins: true, canSeeFavourites: true, canEditProfile: true, userId: 'ann' })
    expect(result.current.favourites.map((p) => p.id)).toEqual(['copy', 'self-fav'])
    await waitFor(() => expect(result.current.images.items[0]?.pinId).toBe('o1'))
    expect(backend.listProfileImages).not.toHaveBeenCalled()
    act(() => result.current.setVisibilityFilter('private'))
    expect(result.current.ownPins.map((p) => p.id)).toEqual(['priv'])
    act(() => result.current.setVisibilityFilter('public'))
    expect(result.current.ownPins.map((p) => p.id)).toEqual(['pub', 'self-fav'])
  })

  it('load more uses the keyset of the last published pin', async () => {
    const page1 = Array.from({ length: PUBLISHED_PAGE_SIZE }, (_, i) => pin(`p${i}`, i))
    const listProfilePins = vi.fn(async (_u: string, sort: string, page: { afterPinId?: string | null }) => ({
      pins: sort === 'popular' ? [] : page.afterPinId ? [pin('last', 40)] : page1,
      error: null,
    }))
    const backend = fakeProfile({ listProfilePins })
    const { wrapper } = harness(null)
    const { result } = renderHook(() => useProfileData(BOB, backend), { wrapper })
    await waitFor(() => expect(result.current.published.items).toHaveLength(PUBLISHED_PAGE_SIZE))
    expect(result.current.published.hasMore).toBe(true)
    act(() => result.current.published.loadMore())
    await waitFor(() => expect(result.current.published.items).toHaveLength(PUBLISHED_PAGE_SIZE + 1))
    expect(listProfilePins).toHaveBeenCalledWith('bob', 'published', {
      limit: PUBLISHED_PAGE_SIZE,
      afterPublishedAt: page1[PUBLISHED_PAGE_SIZE - 1].publishedAt,
      afterPinId: `p${PUBLISHED_PAGE_SIZE - 1}`,
    })
    expect(result.current.published.hasMore).toBe(false)
  })

  it('drops a late response for an earlier target (generation guard)', async () => {
    let releaseSlow: (v: { total: number; error: null }) => void = () => {}
    const getProfileFavoriteTotal = vi.fn((userId: string) =>
      userId === 'slow'
        ? new Promise<{ total: number | null; error: null }>((resolve) => (releaseSlow = resolve))
        : Promise.resolve({ total: 5, error: null }),
    )
    const backend = fakeProfile({ getProfileFavoriteTotal })
    const { wrapper } = harness(null)
    const { result, rerender } = renderHook(({ t }: { t: ProfileTarget }) => useProfileData(t, backend), {
      wrapper,
      initialProps: { t: { userId: 'slow' } as ProfileTarget },
    })
    rerender({ t: { userId: 'fast' } })
    await waitFor(() => expect(result.current.favouriteTotal).toBe(5))
    await act(async () => releaseSlow({ total: 99, error: null }))
    expect(result.current.favouriteTotal).toBe(5)
  })

  it('sign-out clears the own profile at once', async () => {
    const backend = fakeProfile()
    const { wrapper, emit } = harness(ANN, [own('priv')])
    const { result } = renderHook(() => useProfileData('self', backend), { wrapper })
    await waitFor(() => expect(result.current.ownPins).toHaveLength(1))
    await waitFor(() => expect(result.current.images.items).toHaveLength(1))
    await emit(null)
    await waitFor(() => expect(result.current.status).toBe('missing'))
    expect(result.current).toMatchObject({ isOwn: false, ownPins: [], favourites: [], userId: null })
    expect(result.current.images.items).toEqual([])
    expect(result.current.topPins).toEqual([])
  })
})
