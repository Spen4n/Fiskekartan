import { useEffect, useId, useRef, useState } from 'react'
import type { Species } from '../supabase/backend'
import FishCard from './FishCard'
import { displayNameForSearchResult } from './searchDisplay'
import SpeciesDetail from './SpeciesDetail'
import { useSpeciesBackend } from './SpeciesContext'
import { useSpeciesNavigation } from './useSpeciesNavigation'
import './species.css'

export interface FishCompendiumProps {
  onClose: () => void
  /** Open directly on the detail of this species (used by the pin info card). */
  initialSpeciesId?: number
}

export const LIST_ERROR = "The fish list couldn't be loaded. Check your connection and try again."
export const UNAVAILABLE = 'The Fish Compendium is not available right now.'

export const SEARCH_DEBOUNCE_MS = 200
export const SEARCH_LIMIT = 10
export const SEARCH_LIMIT_HINT = 'Showing the first 10 matches. Type more to narrow the search.'
export const SEARCH_ERROR = "Search didn't work. Check your connection and try again."

type ListState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; species: Species[] }
/** The outcome of the search for one trimmed query. Outcomes of other queries are not shown. */
type SearchState = { query: string; status: 'error' } | { query: string; status: 'ready'; species: Species[] }

/**
 * Fish Compendium panel. Works for guests: it reads approved species only, which the database
 * allows for the anonymous role.
 *
 * An empty query shows the full list (`listSpecies`). A typed query uses the same server search as
 * the pin species picker (`searchSpecies`: case and accent insensitive substring search on names,
 * aliases and scientific names, at most 10 results), so both places always agree.
 *
 * No focus trap, like AuthPanel: Tab can reach the global fullscreen button, which stays on top.
 */
export default function FishCompendium({ onClose, initialSpeciesId }: FishCompendiumProps) {
  const backend = useSpeciesBackend()
  const panelRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const nav = useSpeciesNavigation(initialSpeciesId)
  const [list, setList] = useState<ListState>({ status: 'loading' })
  const [query, setQuery] = useState('')
  const [searchState, setSearch] = useState<SearchState | null>(null)

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    panelRef.current?.focus()
    return () => opener?.focus()
  }, [])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  useEffect(() => {
    if (!backend) return
    let current = true
    backend.listSpecies().then(
      (result) => {
        if (!current) return
        setList(result.error || !result.species ? { status: 'error' } : { status: 'ready', species: result.species })
      },
      () => {
        if (current) setList({ status: 'error' })
      },
    )
    return () => {
      current = false
    }
  }, [backend])

  // Debounced server search for a non-empty query, the same `searchSpecies` as the pin species
  // picker. Every query change bumps the generation, so an answer for an older query is ignored.
  const generation = useRef(0)
  useEffect(() => {
    const counter = generation
    const mine = ++counter.current
    const q = query.trim()
    if (!backend || !q) return
    const timer = setTimeout(() => {
      backend.searchSpecies(q).then(
        (result) => {
          if (mine !== counter.current) return
          setSearch(
            result.error || !result.species
              ? { query: q, status: 'error' }
              : { query: q, status: 'ready', species: result.species },
          )
        },
        () => {
          if (mine === counter.current) setSearch({ query: q, status: 'error' })
        },
      )
    }, SEARCH_DEBOUNCE_MS)
    return () => {
      clearTimeout(timer)
      counter.current++
    }
  }, [backend, query])

  const trimmed = query.trim()
  const search = searchState && searchState.query === trimmed ? searchState : null

  let body
  if (nav.view.kind === 'detail') {
    body = <SpeciesDetail speciesId={nav.view.speciesId} onBack={nav.back} />
  } else if (!backend) {
    body = <p className="fish-compendium__note fish-compendium__note--error" role="alert">{UNAVAILABLE}</p>
  } else if (list.status === 'loading') {
    body = <p className="fish-compendium__note" role="status">Loading…</p>
  } else if (list.status === 'error') {
    body = <p className="fish-compendium__note fish-compendium__note--error" role="alert">{LIST_ERROR}</p>
  } else {
    const shown = trimmed ? (search?.status === 'ready' ? search.species : null) : list.species
    let listBody
    if (shown === null) {
      listBody =
        search?.status === 'error' ? (
          <p className="fish-compendium__note fish-compendium__note--error" role="alert">{SEARCH_ERROR}</p>
        ) : (
          <p className="fish-compendium__note" role="status">Searching…</p>
        )
    } else if (shown.length === 0) {
      listBody = <p className="fish-compendium__note" role="status">No fish match your search.</p>
    } else {
      listBody = (
        <>
          <ul className="fish-compendium__list" aria-label="Fish species">
            {shown.map((s) => (
              <li key={s.id}>
                <FishCard
                  species={s}
                  onSelect={nav.openSpecies}
                  displayName={trimmed ? displayNameForSearchResult(s) : undefined}
                />
              </li>
            ))}
          </ul>
          {trimmed && shown.length === SEARCH_LIMIT && (
            <p className="fish-compendium__note" role="status">{SEARCH_LIMIT_HINT}</p>
          )}
        </>
      )
    }
    body = (
      <>
        <input
          type="search"
          className="fish-compendium__search"
          aria-label="Search fish"
          placeholder="Search fish"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoComplete="off"
        />
        {listBody}
      </>
    )
  }

  return (
    <div
      className="fish-compendium"
      role="dialog"
      aria-labelledby={titleId}
      tabIndex={-1}
      ref={panelRef}
    >
      <h2 id={titleId} className="fish-compendium__title">Fish Compendium</h2>
      <div className="fish-compendium__body">{body}</div>
      <div className="fish-compendium__footer">
        <button type="button" className="fish-compendium__button" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  )
}
