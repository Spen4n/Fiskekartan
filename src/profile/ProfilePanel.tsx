/**
 * Container of the profile view (D-48 pattern): useProfileData -> ProfileView. Maps data to plain
 * props, owns the open/closed state of the list, the click handling of cards and the own-only
 * controls (Edit Pin Design, Sign out). No markup of its own beyond the controls.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../auth'
import { useIsMobile } from '../hooks/useIsMobile'
import { useViewOnMap } from '../map/MapNavigationContext'
import PinCreator from '../pin-creator/PinCreator'
import { usePinPopup, type KnownPinFields } from '../pins/popup/PinPopupContext'
import { useFavourites } from '../pins/favourites/FavouritesContext'
import PinSlot3D from '../pins/popup/PinSlot3D'
import type { OwnPin, ProfilePin } from '../supabase/backend'
import type { ProfileTarget } from './ProfileNavigationContext'
import type { ProfileCard } from './ProfileParts'
import ProfileView from './ProfileView'
import { useProfileData } from './useProfileData'

/** Own list: cards revealed at once and per "Load more" (client-side, the list is already loaded). */
export const OWN_LIST_PAGE = 6
/** Wait for a possible second click before a single click opens the popup (desktop with a map only). */
export const DOUBLE_CLICK_DELAY_MS = 250

export interface ProfilePanelProps {
  target: ProfileTarget
  onClose: () => void
  onBack: () => void
}

interface CardInfo {
  latitude: number
  longitude: number
  known?: KnownPinFields
}

const sortKey = (p: OwnPin) => p.publishedAt ?? p.createdAt

export default function ProfilePanel({ target, onClose, onBack }: ProfilePanelProps) {
  const data = useProfileData(target)
  const { openList: openFavourites } = useFavourites()
  const auth = useAuth()
  const { openPinPopup, openPinId } = usePinPopup()
  const { available: mapAvailable, viewOnMap } = useViewOnMap()
  const isMobile = useIsMobile()
  const panelRef = useRef<HTMLDivElement>(null)
  const [listOpen, setListOpen] = useState(false)
  const [ownVisible, setOwnVisible] = useState(OWN_LIST_PAGE)
  const [creatorOpen, setCreatorOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const closeCreator = useCallback(() => setCreatorOpen(false), [])

  useEffect(() => {
    panelRef.current?.focus()
  }, [])
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )

  // Escape steps back, unless a layer above handles it (pin popup, Pin Creator).
  useEffect(() => {
    if (creatorOpen || openPinId !== null) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onBack()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onBack, creatorOpen, openPinId])

  const { topPins, ownPins, published, canSeePrivatePins } = data
  const ownSorted = useMemo(
    () => [...ownPins].sort((a, b) => sortKey(a).localeCompare(sortKey(b)) || a.id.localeCompare(b.id)),
    [ownPins],
  )

  const { cards: infos, topCards, listCards } = useMemo(() => {
    const infos = new Map<string, CardInfo>()
    const fromPublic = (p: ProfilePin): ProfileCard => {
      infos.set(p.id, { latitude: p.latitude, longitude: p.longitude })
      return { id: p.id, name: p.name, favouriteCount: p.popularity }
    }
    const fromOwn = (p: OwnPin): ProfileCard => {
      infos.set(p.id, {
        latitude: p.latitude,
        longitude: p.longitude,
        known: { name: p.name, permitRequired: p.permitRequired, visibility: p.visibility, pinType: p.pinType },
      })
      return { id: p.id, name: p.name, favouriteCount: p.favoriteCount ?? null, visibility: p.visibility }
    }
    const topCards = topPins.map(fromPublic)
    const listCards = canSeePrivatePins ? ownSorted.slice(0, ownVisible).map(fromOwn) : published.items.map(fromPublic)
    return { cards: infos, topCards, listCards }
  }, [topPins, ownSorted, ownVisible, published.items, canSeePrivatePins])

  const delayed = mapAvailable && !isMobile
  const open = useCallback(
    (card: ProfileCard) => openPinPopup(card.id, infos.get(card.id)?.known),
    [openPinPopup, infos],
  )
  const onActivate = useCallback(
    (card: ProfileCard) => {
      if (timer.current) clearTimeout(timer.current)
      if (!delayed) return open(card)
      timer.current = setTimeout(() => open(card), DOUBLE_CLICK_DELAY_MS)
    },
    [delayed, open],
  )
  const onDoubleActivate = useCallback(
    (card: ProfileCard) => {
      if (timer.current) clearTimeout(timer.current)
      const info = infos.get(card.id)
      if (info) viewOnMap({ latitude: info.latitude, longitude: info.longitude, pinId: card.id })
    },
    [infos, viewOnMap],
  )

  const setFilter = (value: 'all' | 'private' | 'public') => {
    data.setVisibilityFilter(value)
    setOwnVisible(OWN_LIST_PAGE)
  }

  async function onSignOut() {
    setError(null)
    const failure = await auth.signOut()
    if (failure) setError(failure)
  }

  const actions = data.canEditProfile ? (
    <>
      <button type="button" className="pf-button" onClick={() => setCreatorOpen(true)}>
        Edit Pin Design
      </button>
      <button type="button" className="pf-button" onClick={onSignOut}>
        Sign out
      </button>
      {error && (
        <p className="pf-note pf-note--error" role="alert">
          {error}
        </p>
      )}
    </>
  ) : null

  return (
    <>
      <ProfileView
        panelRef={panelRef}
        status={data.status}
        username={data.username}
        pin={data.design ? <PinSlot3D key={data.userId} design={data.design} /> : <p className="pf-note">Loading pin…</p>}
        favouriteTotal={data.favouriteTotal}
        topCards={topCards}
        onActivateCard={onActivate}
        onDoubleActivateCard={mapAvailable ? onDoubleActivate : undefined}
        listOpen={listOpen}
        onToggleList={() => setListOpen((v) => !v)}
        listCards={listCards}
        listHasMore={canSeePrivatePins ? ownVisible < ownSorted.length : published.hasMore}
        listLoading={canSeePrivatePins ? false : published.loading}
        listFailed={canSeePrivatePins ? false : published.failed}
        onLoadMore={canSeePrivatePins ? () => setOwnVisible((n) => n + OWN_LIST_PAGE) : published.loadMore}
        filter={canSeePrivatePins ? { value: data.visibilityFilter, onChange: setFilter } : null}
        actions={actions}
        onOpenFavourites={data.canSeeFavourites ? () => { onClose(); openFavourites() } : undefined}
        onBack={onBack}
        onClose={onClose}
      />
      {creatorOpen && data.canEditProfile && <PinCreator onClose={closeCreator} />}
    </>
  )
}
