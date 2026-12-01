import { useEffect, useState } from 'react'
import type { Species } from '../supabase/backend'
import { useFishLanguage, registerName } from './fishLanguage'
import FishIllustration from './FishIllustration'
import { useSpeciesBackend } from './SpeciesContext'
import './species.css'

export interface SpeciesDetailProps {
  speciesId: number
  onBack?: () => void
  backLabel?: string
}

type State =
  | { speciesId: number; status: 'ready'; species: Species }
  | { speciesId: number; status: 'missing' | 'error' }

export const DETAIL_ERROR = "This species couldn't be loaded. Check your connection and try again."
export const DETAIL_MISSING = 'This species is not available.'
export const INFORMATION_LATER = 'A full profile has not been published yet.'

/** Detail of one species, looked up by id. Reusable inside any panel (see `useSpeciesNavigation`). */
export default function SpeciesDetail({ speciesId, onBack, backLabel = 'Back to list' }: SpeciesDetailProps) {
  const lang = useFishLanguage()
  const backend = useSpeciesBackend()
  const [state, setState] = useState<State | null>(null)

  useEffect(() => {
    if (!backend) return
    let current = true
    backend.getSpecies(speciesId).then(
      (result) => {
        if (!current) return
        if (result.error) setState({ speciesId, status: 'error' })
        else if (!result.species) setState({ speciesId, status: 'missing' })
        else setState({ speciesId, status: 'ready', species: result.species })
      },
      () => {
        if (current) setState({ speciesId, status: 'error' })
      },
    )
    return () => {
      current = false
    }
  }, [backend, speciesId])

  const shown = state && state.speciesId === speciesId ? state : null
  let body
  if (!backend || shown?.status === 'error') {
    body = <p className="fish-compendium__note fish-compendium__note--error" role="alert">{DETAIL_ERROR}</p>
  } else if (!shown) {
    body = <p className="fish-compendium__note" role="status">Loading…</p>
  } else if (shown.status === 'missing') {
    body = <p className="fish-compendium__note" role="status">{DETAIL_MISSING}</p>
  } else if (shown.status === 'ready') {
    const s = shown.species
    body = (
      <>
        <FishIllustration speciesId={s.id} slug={s.slug} size="large" />
        <h3 className="species-detail__name">{registerName(s,lang)}</h3>
        <p className="species-detail__scientific">
          <i>{s.scientificName}</i>
        </p>
        <p className="species-detail__row">Swedish name: {s.nameSv}</p>
        <p className="species-detail__later">{INFORMATION_LATER}</p>
      </>
    )
  } else {
    body = <p className="fish-compendium__note fish-compendium__note--error" role="alert">{DETAIL_ERROR}</p>
  }

  return (
    <div className="species-detail" data-species-id={speciesId}>
      {onBack && <button type="button" className="fish-compendium__button species-detail__back" onClick={onBack}>
        {backLabel}
      </button>}
      {body}
    </div>
  )
}
