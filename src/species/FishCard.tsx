import type { Species } from '../supabase/backend'
import { useFishLanguage, registerName } from './fishLanguage'
import FishIllustration from './FishIllustration'
import './species.css'

export interface FishCardProps {
  species: Species
  /** When given, the card is one button whose accessible name is the species name. */
  onSelect?: (speciesId: number) => void
  size?: 'compact' | 'regular'
  /** Defaults to true for `regular` and false for `compact`. */
  showScientificName?: boolean
  /** Headline name override (search results). Otherwise uses the preferred fish name language. */
  displayName?: string
  /** Show the profile illustration when one is available (silhouette otherwise). Default false. */
  illustrated?: boolean
  /**
   * `inline` (default): illustration beside the name. `stacked`: a column with the illustration frame on top
   * and the name under it (two lines at most, whole words only), for grids of cards.
   */
  layout?: 'inline' | 'stacked'
}

/** Reusable species card. The species is identified by `species.id` everywhere. */
export default function FishCard({ species, onSelect, size = 'regular', showScientificName, displayName, illustrated, layout = 'inline' }: FishCardProps) {
  const language = useFishLanguage()
  const name = displayName ?? registerName(species, language)
  const scientific = showScientificName ?? size === 'regular'
  const className = `fish-card fish-card--${size}${layout === 'stacked' ? ' fish-card--stacked' : ''}`
  const content = (
    <>
      <FishIllustration speciesId={species.id} slug={species.slug} size={size} illustrated={illustrated} name={name} />
      <span className="fish-card__text">
        <span className={layout === 'stacked' ? 'fish-card__name fish-card__name--nobreak' : 'fish-card__name'}>{name}</span>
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
      data-species-target={species.id}
      onClick={() => onSelect(species.id)}
    >
      {content}
    </button>
  )
}
