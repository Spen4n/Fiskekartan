/**
 * Container of the species flow shared by the pin panel and the area panel:
 * species card -> compact view -> (button) full Fish Compendium. The compact view stays mounted below
 * the Compendium dialog, so closing the Compendium returns to it with the host panel untouched.
 */
import { useEffect, useRef, useState } from 'react'
import FishCompendium from '../../species/FishCompendium'
import { registerName, useFishLanguage } from '../../species/fishLanguage'
import { useContentSource, useSpeciesContent } from '../../species/speciesContent'
import type { Species } from '../../supabase/backend'
import PinSpeciesCompact from './PinSpeciesCompact'

export interface PinSpeciesFlowProps {
  species: Species
  backLabel: string
  onBack: () => void
  /** Selector of the species card that gets focus again when the compact view closes. */
  returnFocusSelector: string
}

export default function PinSpeciesFlow({ species, backLabel, onBack, returnFocusSelector }: PinSpeciesFlowProps) {
  const language = useFishLanguage()
  const content = useSpeciesContent(species.id)
  const { mode, reader } = useContentSource()
  const [full, setFull] = useState(false)
  const selector = useRef(returnFocusSelector)
  useEffect(
    () => () => {
      requestAnimationFrame(() => document.querySelector<HTMLElement>(selector.current)?.focus())
    },
    []
  )
  const allowed = content.status === 'published' || content.status === 'review'
  return (
    <>
      <PinSpeciesCompact
        speciesId={species.id}
        slug={species.slug}
        name={registerName(species, language)}
        scientificName={species.scientificName}
        content={content}
        backLabel={backLabel}
        onBack={onBack}
        onViewCompendium={allowed ? () => setFull(true) : undefined}
      />
      {full && allowed && (
        <FishCompendium
          initialSpeciesId={species.id}
          reader={mode === 'review' ? (reader ?? undefined) : undefined}
          editorial={mode === 'review'}
          onClose={() => setFull(false)}
          closeLabel="Back to species"
          returnFocusSelector="[data-open-compendium]"
        />
      )}
    </>
  )
}
