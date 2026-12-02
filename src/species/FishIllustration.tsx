import { useState, type CSSProperties } from 'react'
import { useSpeciesContent, type SpeciesIllustration } from './speciesContent'
import { subjectFit } from './subjectPosition'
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

/** Width / height of the photo frame per size (matches species.css). */
const FRAME_ASPECT = { compact: 4 / 3, regular: 4 / 3, large: 3 / 2 } as const

/**
 * The illustration image: whole plate visible (contain). When subject bounds are known the plate is scaled up (never\n * wider than the frame) so the subject band fills the frame, and shifted to centre the band.\n */
export function IllustrationImage({
  art, name, size, lazy = true, onError,
}: {
  art: SpeciesIllustration
  name: string
  size: keyof typeof FRAME_ASPECT
  lazy?: boolean
  onError?: () => void
}) {
  const fit = subjectFit(art, FRAME_ASPECT[size])
  const style: CSSProperties | undefined = fit.scale > 1 || fit.shiftPercent !== 0
    ? { transform: `translateY(${fit.shiftPercent.toFixed(2)}%) scale(${fit.scale.toFixed(3)})` }
    : undefined
  return (
    <img
      src={art.url}
      alt={name}
      style={style}
      data-framed={art.subject ? '' : undefined}
      loading={lazy ? 'lazy' : undefined}
      decoding="async"
      draggable={false}
      onError={onError}
    />
  )
}

function Resolved({ speciesId, name, size }: { speciesId: number; name: string; size: keyof typeof FRAME_ASPECT }) {
  const content = useSpeciesContent(speciesId)
  const [broken, setBroken] = useState<string | null>(null)
  const art = 'illustration' in content ? content.illustration : null
  if (!art || broken === art.url) return <Silhouette />
  return <IllustrationImage art={art} name={name} size={size} onError={() => setBroken(art.url)} />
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
      {illustrated ? <Resolved speciesId={speciesId} name={name} size={size} /> : <Silhouette />}
    </span>
  )
}
