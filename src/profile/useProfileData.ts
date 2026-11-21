/**
 * Logic layer of the profile view (M2, D-48 pattern): plain data and actions for the presentational
 * components of M3. No UI, no backend calls in components.
 *
 * Everything is keyed by the stable user id. Another user's design and username can only be read
 * through `get_public_profile(username)`, so `target.username` (the hint from `get_pin_owner_info`) is
 * needed for them; without it `username` and `design` stay null while the id-keyed data still loads
 * (backend gap: there is no profile read by user id, and none is added in M2).
 *
 * Guests and other users only ever get public data (the RPCs enforce it). Own-only data (private
 * pins, favourites) comes from the signed-in user's own pin list and is returned only when `isOwn`.
 * Responses that belong to an earlier target, user or request are dropped (generation guards), and
 * everything reads as empty at once after sign-out or a user change.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../auth'
import { useOwnDesign } from '../pin-creator/OwnDesignContext'
import type { PinDesign } from '../pin-design/types'
import { validatePinDesign } from '../pin-design/validatePinDesign'
import { useOwnPins } from '../pins/OwnPinsContext'
import type { OwnPin, ProfileBackend, ProfileImage, ProfilePin } from '../supabase/backend'
import { useProfileBackend } from './ProfileBackendContext'
import type { ProfileTarget } from './ProfileNavigationContext'

export const TOP_PINS = 3
export const PUBLISHED_PAGE_SIZE = 20
export const IMAGES_PAGE_SIZE = 24

export type OwnPinsVisibilityFilter = 'all' | 'private' | 'public'

export interface PagedList<T> {
  items: T[]
  hasMore: boolean
  loading: boolean
  /** The last request failed (items already loaded stay). */
  failed: boolean
  loadMore(): void
}

export interface ProfileData {
  /** `missing`: no visitable profile for the username (or signed out for 'self'). */
  status: 'loading' | 'ready' | 'missing' | 'error'
  userId: string | null
  isOwn: boolean
  /** Permission flags for the presentational layer. */
  canSeePrivatePins: boolean
  canSeeFavourites: boolean
  canEditProfile: boolean
  username: string | null
  /** Validated design; null while unknown (see the gap above). */
  design: PinDesign | null
  /** Favourites received over public Normal_Pins; null until loaded. */
  favouriteTotal: number | null
  /** Up to three most popular public pins. */
  topPins: ProfilePin[]
  /** Public Normal_Pins, oldest published first. */
  published: PagedList<ProfilePin>
  /** Own only: own Normal_Pins, filtered client-side. Empty when not own. */
  ownPins: OwnPin[]
  visibilityFilter: OwnPinsVisibilityFilter
  setVisibilityFilter(filter: OwnPinsVisibilityFilter): void
  /** Own only: Favorite_Copies plus own pins marked as self-favourite. */
  favourites: OwnPin[]
  /** Public images of a visitor view, or all own images. */
  images: PagedList<ProfileImage>
}

interface PagedState<T> {
  key: string | null
  items: T[]
  hasMore: boolean
  loading: boolean
  failed: boolean
}

function usePaged<T>(
  key: string | null,
  pageSize: number,
  fetchPage: (last: T | undefined) => Promise<T[] | null>,
): PagedList<T> {
  const [state, setState] = useState<PagedState<T>>({ key: null, items: [], hasMore: false, loading: false, failed: false })
  const generation = useRef(0)
  const fetchRef = useRef(fetchPage)
  useEffect(() => {
    fetchRef.current = fetchPage
  })

  const run = useCallback(
    (k: string, last: T | undefined) => {
      const mine = ++generation.current
      const finish = (items: T[] | null) => {
        if (mine !== generation.current) return
        setState((previous) =>
          items === null
            ? { ...previous, key: k, loading: false, failed: true }
            : {
                key: k,
                items: last === undefined ? items : [...previous.items, ...items],
                hasMore: items.length >= pageSize,
                loading: false,
                failed: false,
              },
        )
      }
      // A first page needs no state change: a key mismatch already reads as loading and empty.
      fetchRef.current(last).then(finish, () => finish(null))
    },
    [pageSize],
  )

  useEffect(() => {
    if (key === null) return
    const counter = generation
    run(key, undefined)
    // Invalidates a request still in flight for the previous key (target, user or sign-out).
    return () => {
      counter.current++
    }
  }, [key, run])

  const current = state.key === key && key !== null ? state : null
  const loadMore = useCallback(() => {
    if (key === null || !current || current.loading || !current.hasMore) return
    setState((previous) => ({ ...previous, loading: true, failed: false }))
    run(key, current.items[current.items.length - 1])
  }, [key, current, run])

  return {
    items: current?.items ?? [],
    hasMore: current?.hasMore ?? false,
    loading: key !== null && (!current || current.loading),
    failed: current?.failed ?? false,
    loadMore,
  }
}

interface Identity {
  key: string
  status: 'ready' | 'missing' | 'error'
  username: string | null
  design: unknown
  total: number | null
  top: ProfilePin[]
}

export function useProfileData(target: ProfileTarget | null, backendOverride?: ProfileBackend | null): ProfileData {
  const contextBackend = useProfileBackend()
  const backend = backendOverride === undefined ? contextBackend : backendOverride
  const auth = useAuth()
  const { design: ownDesign } = useOwnDesign()
  const { pins: ownAllPins } = useOwnPins()
  const [visibilityFilter, setVisibilityFilter] = useState<OwnPinsVisibilityFilter>('all')

  const signedInId = auth.status === 'signed-in' ? auth.userId : null
  const userId = target === 'self' ? signedInId : (target?.userId ?? null)
  const isOwn = userId !== null && userId === signedInId
  const hint = target !== null && target !== 'self' && !isOwn ? (target.username ?? null) : null
  const needsLookup = hint !== null
  const identityKey = userId === null ? null : `${userId}|${hint ?? ''}|${isOwn ? 'own' : 'other'}`

  // Identity, favourite total and top three share one effect and one key.
  const [identity, setIdentity] = useState<Identity | null>(null)
  useEffect(() => {
    if (!backend || identityKey === null || userId === null) return
    let current = true
    const patch = (part: Partial<Identity>) => {
      if (!current) return
      setIdentity((previous) => ({
        ...(previous && previous.key === identityKey
          ? previous
          : { key: identityKey, status: 'ready', username: null, design: null, total: null, top: [] }),
        ...part,
      }))
    }
    if (hint) {
      backend.getPublicProfileByUsername(hint).then(
        (r) => {
          if (r.error) patch({ status: 'error' })
          else if (!r.profile || r.profile.userId !== userId) patch({ status: 'missing' })
          else patch({ status: 'ready', username: r.profile.username, design: r.profile.design })
        },
        () => patch({ status: 'error' }),
      )
    } else {
      patch({})
    }
    backend.getProfileFavoriteTotal(userId).then(
      (r) => patch({ total: r.error ? null : r.total }),
      () => {},
    )
    backend.listProfilePins(userId, 'popular', { limit: TOP_PINS }).then(
      (r) => patch({ top: r.error || !r.pins ? [] : r.pins.slice(0, TOP_PINS) }),
      () => {},
    )
    return () => {
      current = false
    }
  }, [backend, identityKey, userId, hint])
  const idState = identity && identity.key === identityKey ? identity : null

  const published = usePaged<ProfilePin>(backend && userId ? `pub|${userId}` : null, PUBLISHED_PAGE_SIZE, async (last) => {
    if (!backend || !userId) return null
    const r = await backend.listProfilePins(userId, 'published', {
      limit: PUBLISHED_PAGE_SIZE,
      afterPublishedAt: last?.publishedAt ?? null,
      afterPinId: last?.id ?? null,
    })
    return r.error ? null : r.pins
  })

  const images = usePaged<ProfileImage>(
    backend && userId ? `img|${userId}|${isOwn ? 'own' : 'other'}` : null,
    IMAGES_PAGE_SIZE,
    async (last) => {
      if (!backend || !userId) return null
      const page = { limit: IMAGES_PAGE_SIZE, afterPinId: last?.pinId ?? null, afterSortOrder: last?.sortOrder ?? null }
      const r = isOwn ? await backend.listOwnImages(page) : await backend.listProfileImages(userId, page)
      return r.error ? null : r.images
    },
  )

  const ownPins = useMemo(
    () =>
      isOwn
        ? ownAllPins.filter((p) => p.pinType === 'normal' && (visibilityFilter === 'all' || p.visibility === visibilityFilter))
        : [],
    [isOwn, ownAllPins, visibilityFilter],
  )
  const favourites = useMemo(
    () => (isOwn ? ownAllPins.filter((p) => p.pinType === 'favorite' || p.isFavorite === true) : []),
    [isOwn, ownAllPins],
  )

  let status: ProfileData['status']
  if (!backend && !isOwn) status = 'error'
  else if (userId === null) status = 'missing'
  else if (isOwn) status = 'ready'
  else status = idState ? idState.status : needsLookup ? 'loading' : 'ready'

  let design: PinDesign | null = null
  if (isOwn) design = ownDesign
  else if (idState && idState.design !== null) {
    const checked = validatePinDesign(idState.design)
    if (checked.ok) design = checked.value
  }

  return {
    status,
    userId,
    isOwn,
    canSeePrivatePins: isOwn,
    canSeeFavourites: isOwn,
    canEditProfile: isOwn,
    username: isOwn ? auth.username : (idState?.username ?? null),
    design,
    favouriteTotal: idState?.total ?? null,
    topPins: idState?.top ?? [],
    published,
    ownPins,
    visibilityFilter,
    setVisibilityFilter,
    favourites,
    images,
  }
}
