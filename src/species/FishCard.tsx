import type { Species } from '../supabase/backend'
import FishIllustration from './FishIllustration'
import './species.css'

export interface FishCardProps {
  species: Species
  /** When given, the card is one button whose accessible name is the species name. */
  onSelect?: (speciesId: number) => void
  size?: 'compact' | 'regular'
  /** Defaults to true for `regular` and false for `compact`. */
  showScientificName?: boolean
  /** Headline name override (search results). Defaults to the English name. */
  displayName?: string
}

/** Reusable species card. The species is identified by `species.id` everywhere. */
export default function FishCard({ species, onSelect, size = 'regular', showScientificName, displayName }: FishCardProps) {
  const name = displayName ?? species.nameEn
  const scientific = showScientificName ?? size === 'regular'
  const className = `fish-card fish-card--${size}`
  const content = (
    <>
      <FishIllustration speciesId={species.id} slug={species.slug} size={size} />
      <span className="fish-card__text">
        <span className="fish-card__name">{name}</span>
        {scientific && <i className="fish-card__scientific">{species.scientificName}</i>}
      </span>
    </>
  )
  if (!onSelect) return <span className={className}>{content}</span>
  return (
    <button
      type="button"
      className={`${className} fish-card--button`}
      aria-label={name}
      onClick={() => onSelect(species.id)}
    >
      {content}
    </button>
  )
}
