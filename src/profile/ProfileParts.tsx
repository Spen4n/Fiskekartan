/**
 * Small presentational parts of the profile view (D-48 pattern): plain props, no hooks, no backend.
 * Restyle through `profile.css`; do not add data access here.
 */
import type { ReactNode } from 'react'

/** What a spot card shows. Built by the container from ProfilePin / OwnPin. */
export interface ProfileCard {
  id: string
  name: string
  /** Small heart count; null = not known (own private pins). */
  favouriteCount: number | null
  /** Own list only: shows a Private/Public badge. */
  visibility?: 'private' | 'public'
}

export function MapGlyph() {
  return (
    <svg className="pf-card__glyph" viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" focusable="false">
      <path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z M9 4v14 M15 6v14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  )
}

export function ProfileSection({ title, className, children }: { title: string; className?: string; children: ReactNode }) {
  return (
    <section className={`pf-section${className ? ` ${className}` : ''}`}>
      <h3 className="pf-section__title">{title}</h3>
      {children}
    </section>
  )
}

/** A reserved, clearly non-interactive area for a later feature. Never a button. */
export function ProfilePlaceholder({ title, text = 'Coming soon', icon }: { title: string; text?: string; icon?: ReactNode }) {
  return (
    <div className="pf-placeholder" role="group" aria-label={`${title}, ${text}`}>
      {icon && (
        <span className="pf-placeholder__icon" aria-hidden="true">
          {icon}
        </span>
      )}
      <span className="pf-placeholder__title">{title}</span>
      <span className="pf-placeholder__text">{text}</span>
    </div>
  )
}

export function ProfileHeader({
  username,
  favouriteTotal,
  onBack,
  onClose,
}: {
  username: string | null
  favouriteTotal: number | null
  onBack: () => void
  onClose: () => void
}) {
  return (
    <header className="pf-header">
      <button type="button" className="pf-button pf-button--icon" onClick={onBack} aria-label="Back">
        ‹
      </button>
      <div className="pf-header__who">
        <h2 id="profile-title" className="pf-title">
          {username ?? 'Profile'}
        </h2>
        <p className="pf-favs" data-testid="profile-favourites">
          <span aria-hidden="true">♥</span> <strong>{favouriteTotal ?? '–'}</strong>{' '}
          <span className="pf-favs__label">favourites received</span>
        </p>
      </div>
      <button type="button" className="pf-button pf-button--icon" onClick={onClose} aria-label="Close">
        ×
      </button>
    </header>
  )
}

/**
 * One spot. `mapSlot` is the reserved mini-map area (D-50): M4 passes a real image node here and
 * nothing else about the card changes. Without it a neutral placeholder with a map glyph is shown.
 */
export function ProfilePinCard({
  card,
  mapSlot,
  onActivate,
  onDoubleActivate,
}: {
  card: ProfileCard
  mapSlot?: ReactNode
  onActivate: (card: ProfileCard) => void
  onDoubleActivate?: (card: ProfileCard) => void
}) {
  return (
    <button
      type="button"
      className="pf-card"
      onClick={() => onActivate(card)}
      onDoubleClick={onDoubleActivate ? () => onDoubleActivate(card) : undefined}
    >
      <span className="pf-card__map" data-placeholder={mapSlot ? undefined : 'true'}>
        {mapSlot ?? <MapGlyph />}
      </span>
      <span className="pf-card__name">{card.name}</span>
      <span className="pf-card__meta">
        {card.visibility && <span className="pf-card__badge">{card.visibility === 'private' ? 'Private' : 'Public'}</span>}
        {card.favouriteCount !== null && (
          <span className="pf-card__count" aria-label={`${card.favouriteCount} favourites`}>
            <span aria-hidden="true">♥</span> {card.favouriteCount}
          </span>
        )}
      </span>
    </button>
  )
}

/** An empty top-three slot. Not focusable, not clickable. */
export function EmptyCardSlot() {
  return (
    <div className="pf-card pf-card--empty" data-testid="profile-empty-slot">
      <span className="pf-card__map" data-placeholder="true" aria-hidden="true">
        <MapGlyph />
      </span>
      <span className="pf-card__name">No spot yet</span>
    </div>
  )
}

export type OwnFilter = 'all' | 'private' | 'public'
const FILTERS: Array<{ id: OwnFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'private', label: 'Private' },
  { id: 'public', label: 'Public' },
]

export function ProfilePinList({
  cards,
  filter,
  hasMore,
  loading,
  failed,
  onLoadMore,
  onActivate,
  onDoubleActivate,
}: {
  cards: ProfileCard[]
  /** Own profile only. */
  filter: { value: OwnFilter; onChange: (value: OwnFilter) => void } | null
  hasMore: boolean
  loading: boolean
  failed: boolean
  onLoadMore: () => void
  onActivate: (card: ProfileCard) => void
  onDoubleActivate?: (card: ProfileCard) => void
}) {
  return (
    <div className="pf-list">
      {filter && (
        <div className="pf-filter" role="group" aria-label="Show spots">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              className="pf-button pf-filter__option"
              aria-pressed={filter.value === f.id}
              onClick={() => filter.onChange(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>
      )}
      <ul className="pf-list__items" data-testid="profile-list">
        {cards.map((card) => (
          <li key={card.id}>
            <ProfilePinCard card={card} onActivate={onActivate} onDoubleActivate={onDoubleActivate} />
          </li>
        ))}
      </ul>
      {cards.length === 0 && !loading && <p className="pf-note">No spots to show.</p>}
      {failed && <p className="pf-note pf-note--error">Could not load more spots.</p>}
      {hasMore && (
        <button type="button" className="pf-button pf-list__more" onClick={onLoadMore} disabled={loading}>
          {loading ? 'Loading…' : 'Load more'}
        </button>
      )}
    </div>
  )
}
