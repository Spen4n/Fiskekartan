/**
 * Presentation of the profile view (D-48 pattern): plain props only, no backend, no auth, no hooks.
 * Own-only content arrives as nodes/props that the container sets only when the permission flags allow.
 */
import type { ReactNode, Ref } from 'react'
import {
  EmptyCardSlot,
  ProfileHeader,
  ProfilePinCard,
  ProfilePinList,
  ProfilePlaceholder,
  ProfileSection,
  type OwnFilter,
  type ProfileCard,
} from './ProfileParts'
import './profile.css'

export const TOP_SLOTS = 3

export interface ProfileViewProps {
  /** For focus on open. */
  panelRef?: Ref<HTMLDivElement>
  status: 'loading' | 'ready' | 'missing' | 'error'
  username: string | null
  /** The animated 3D pin (PinSlot3D) or a fallback node. */
  pin: ReactNode
  favouriteTotal: number | null
  /** At most three; missing slots render as non-interactive placeholders. */
  topCards: ProfileCard[]
  /** Optional per-card mini-map node (M4, D-50). */
  mapSlotFor?: (card: ProfileCard) => ReactNode
  onActivateCard: (card: ProfileCard) => void
  onDoubleActivateCard?: (card: ProfileCard) => void
  listOpen: boolean
  onToggleList: () => void
  listCards: ProfileCard[]
  listHasMore: boolean
  listLoading: boolean
  listFailed: boolean
  onLoadMore: () => void
  /** Own profile only (null otherwise). */
  filter: { value: OwnFilter; onChange: (value: OwnFilter) => void } | null
  /** Own profile only: Edit Pin Design, Sign out. */
  actions: ReactNode
  /** Own profile only. */
  onOpenFavourites?: () => void
  onBack: () => void
  onClose: () => void
}

const MESSAGES: Record<'loading' | 'missing' | 'error', string> = {
  loading: 'Loading profile…',
  missing: 'This profile is not available.',
  error: 'Could not load the profile.',
}

export default function ProfileView(props: ProfileViewProps) {
  const { status, username, panelRef, mapSlotFor } = props
  const name = username ?? 'this angler'
  const top = props.topCards.slice(0, TOP_SLOTS)
  const empty = Array.from({ length: TOP_SLOTS - top.length })
  return (
    <div className="pf-backdrop">
      <div className="pf-frame">
        <div className="pf" role="dialog" aria-labelledby="profile-title" tabIndex={-1} ref={panelRef}>
          <ProfileHeader username={username} favouriteTotal={status === 'ready' ? props.favouriteTotal : null} onBack={props.onBack} onClose={props.onClose} />
          {status !== 'ready' ? (
            <p className="pf-note" role={status === 'error' ? 'alert' : 'status'}>
              {MESSAGES[status]}
            </p>
          ) : (
            <div className="pf__body">
              <div className="pf__pin">{props.pin}</div>
              <div className="pf__main">
                {props.actions && <div className="pf__actions">{props.actions}</div>}
                <ProfileSection title="Most popular spots">
                  <ul className="pf-top" data-testid="profile-top">
                    {top.map((card) => (
                      <li key={card.id}>
                        <ProfilePinCard
                          card={card}
                          mapSlot={mapSlotFor?.(card)}
                          onActivate={props.onActivateCard}
                          onDoubleActivate={props.onDoubleActivateCard}
                        />
                      </li>
                    ))}
                    {empty.map((_, i) => (
                      <li key={`empty-${i}`}>
                        <EmptyCardSlot />
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    className="pf-button pf-more"
                    aria-expanded={props.listOpen}
                    onClick={props.onToggleList}
                  >
                    {props.listOpen ? 'Show less ▴' : 'Show more ▾'}
                  </button>
                  {props.listOpen && (
                    <ProfilePinList
                      cards={props.listCards}
                      filter={props.filter}
                      hasMore={props.listHasMore}
                      loading={props.listLoading}
                      failed={props.listFailed}
                      onLoadMore={props.onLoadMore}
                      onActivate={props.onActivateCard}
                      onDoubleActivate={props.onDoubleActivateCard}
                    />
                  )}
                </ProfileSection>
                {props.onOpenFavourites && (
                  <ProfileSection title="My favourites">
                    <button className="pf-button" type="button" onClick={props.onOpenFavourites}>Open my favourites</button>
                  </ProfileSection>
                )}
                <ProfileSection title="Photos">
                  <ProfilePlaceholder title="Photos" icon="▣" />
                </ProfileSection>
                <ProfileSection title={`More about ${name}`}>
                  <ProfilePlaceholder title={`More about ${name}`} />
                </ProfileSection>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
