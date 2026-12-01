import { useState } from 'react'
import { useSpeciesContent } from './speciesContent'
import './species.css'

export interface FishIllustrationProps {
  /** Stable `species_id`. */
  speciesId: number
  slug?: string
  size?: 'compact' | 'regular' | 'large'
  /**
   * Show the profile illustration when the shared species content resolver has one (published, or the
   * local review reader). The silhouette stays as the fallback and while loading. Off by default so
   * lists never request profiles.
   */
  illustrated?: boolean
  /** Alt text of the image (the species name). */
  name?: string
}

function Silhouette() {
  return (
    <svg viewBox="0 0 64 32" focusable="false">
      <path
        d="M4 16c8-10 20-13 32-10 6 1.500 11 5 16 10-5 5-10 8.500-16 10-12 3-24 0-32-10Z M52 16l10-9v18l-10-9Z"
        fill="currentColor"
        fillRule="evenodd"
      />
      <circle cx="16" cy="14" r="2" fill="#061e19" />
    </svg>
  )
}

function Resolved({ speciesId, name }: { speciesId: number; name: string }) {
  const content = useSpeciesContent(speciesId)
  const [broken, setBroken] = useState<string | null>(null)
  const url = 'illustration' in content ? content.illustration : null
  if (!url || broken === url) return <Silhouette />
  return <img src={url} alt={name} loading="lazy" decoding="async" draggable={false} onError={() => setBroken(url)} />
}

/**
 * The image slot for a species: a neutral silhouette, or (with `illustrated`) the illustration of the
 * profile the resolver returns. FishCard and SpeciesDetail keep their props.
 */
export default function FishIllustration({ speciesId, slug, size = 'regular', illustrated = false, name = '' }: FishIllustrationProps) {
  return (
    <span
      className={`fish-illustration fish-illustration--${size}${illustrated ? ' fish-illustration--photo' : ''}`}
      data-species-id={speciesId}
      data-slug={slug}
      aria-hidden={size === 'large' && illustrated ? undefined : true}
    >
      {illustrated ? <Resolved speciesId={speciesId} name={name} /> : <Silhouette />}
    </span>
  )
}
