import { useCallback, useState } from 'react'

export type SpeciesView = { kind: 'list' } | { kind: 'detail'; speciesId: number }

export interface SpeciesNavigation {
  view: SpeciesView
  openSpecies(speciesId: number): void
  /** Back to the list (or to whatever the host shows when there is no list; see `onBack` of the host). */
  back(): void
}

/**
 * List <-> species detail navigation inside one panel.
 *
 * Seam for the future big pin popup: the popup can own a `useSpeciesNavigation()` (or start with
 * `initialSpeciesId`), render its normal content while `view.kind === 'list'`, and render
 * `<SpeciesDetail speciesId onBack={back} />` after `openSpecies(id)` is called from a FishCard.
 * Species are identified by id only, so the popup needs nothing else from this module.
 */
export function useSpeciesNavigation(initialSpeciesId?: number): SpeciesNavigation {
  const [view, setView] = useState<SpeciesView>(
    initialSpeciesId === undefined ? { kind: 'list' } : { kind: 'detail', speciesId: initialSpeciesId },
  )
  const openSpecies = useCallback((speciesId: number) => setView({ kind: 'detail', speciesId }), [])
  const back = useCallback(() => setView({ kind: 'list' }), [])
  return { view, openSpecies, back }
}
