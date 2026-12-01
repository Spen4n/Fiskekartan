/**
 * Compact species view inside the pin (or area) panel. Presentational: plain props, no backend.
 * Facts come from the shared resolver through the container. A missing fact is never invented;
 * "View in Fish Compendium" is rendered only when the container passes a handler (a profile exists).
 */
import { useEffect, useRef } from 'react'
import FishIllustration, { IllustrationImage } from '../../species/FishIllustration'
import type { SpeciesContentState } from '../../species/speciesContent'

export const NO_VERIFIED_INFO = 'No verified information yet.'
export const NO_FULL_PROFILE = 'A full profile has not been published yet.'

export interface PinSpeciesCompactProps {
  speciesId: number
  slug?: string
  /** Name by the current fish-name language rule. */
  name: string
  scientificName: string
  content: SpeciesContentState
  backLabel: string
  onBack: () => void
  /** Present only when the species has a published (or, in review mode, a review) profile. */
  onViewCompendium?: () => void
}

export default function PinSpeciesCompact({
  speciesId, slug, name, scientificName, content, backLabel, onBack, onViewCompendium,
}: PinSpeciesCompactProps) {
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => root.current?.focus(), [])
  const profile = content.status === 'published' || content.status === 'review' ? content : null
  const facts: Array<[string, string | null]> = profile
    ? [
        ['Typical size', profile.facts.size],
        ['Habitat', profile.facts.habitat],
        ['Diet', profile.facts.diet],
        ['Recommended baits', profile.facts.baits.length ? profile.facts.baits.join(', ') : null],
      ]
    : []
  return (
    <div className="pin-species-compact" data-species-id={speciesId} ref={root} tabIndex={-1}>
      <div className="pin-species-compact__actions">
        <button type="button" className="fish-compendium__button" onClick={onBack}>{backLabel}</button>
        {onViewCompendium && (
          <button type="button" className="fish-compendium__button" data-open-compendium="" onClick={onViewCompendium}>
            View in Fish Compendium
          </button>
        )}
      </div>
      <div className="pin-species-compact__head">
        {profile?.illustration ? (
          <span className="fish-illustration fish-illustration--large fish-illustration--photo" data-species-id={speciesId}>
            <IllustrationImage art={profile.illustration} name={name} size="large" lazy={false} />
          </span>
        ) : (
          <FishIllustration speciesId={speciesId} slug={slug} size="large" />
        )}
        <h3>{name}</h3>
        <i>{scientificName}</i>
        {content.status === 'review' && <span className="pin-species-compact__preview">Editorial preview · Unpublished</span>}
      </div>
      {content.status === 'loading' && <p className="pin-species-compact__note" role="status">Loading…</p>}
      {content.status === 'unavailable' && <p className="pin-species-compact__note">{NO_FULL_PROFILE}</p>}
      {profile && (
        <dl className="pin-species-compact__facts">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value ?? NO_VERIFIED_INFO}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}
