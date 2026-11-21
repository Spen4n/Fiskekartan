import './species.css'

export interface FishIllustrationProps {
  /** Stable `species_id`. A real illustration is looked up by this id (or the slug) later. */
  speciesId: number
  slug?: string
  size?: 'compact' | 'regular' | 'large'
}

/**
 * The single image slot for a species. Today it draws one neutral fish silhouette for every species.
 * To add real illustrations, change this component only (for example, pick an image by `speciesId`
 * or `slug`); FishCard and SpeciesDetail keep their props.
 */
export default function FishIllustration({ speciesId, slug, size = 'regular' }: FishIllustrationProps) {
  return (
    <span
      className={`fish-illustration fish-illustration--${size}`}
      data-species-id={speciesId}
      data-slug={slug}
      aria-hidden="true"
    >
      <svg viewBox="0 0 64 32" focusable="false">
        <path
          d="M4 16c8-10 20-13 32-10 6 1.500 11 5 16 10-5 5-10 8.500-16 10-12 3-24 0-32-10Z M52 16l10-9v18l-10-9Z"
          fill="currentColor"
          fillRule="evenodd"
        />
        <circle cx="16" cy="14" r="2" fill="#061e19" />
      </svg>
    </span>
  )
}
