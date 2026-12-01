import { useFishLanguage, registerName } from '../../species/fishLanguage'
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import FishCard from '../../species/FishCard'
import { displayNameForSearchResult } from '../../species/searchDisplay'
import { useSpeciesBackend } from '../../species/SpeciesContext'
import type { Species } from '../../supabase/backend'
import '../../species/species.css'

/** A pin holds at most 15 species (database: `pin_species.sort_order` 0 to 14). */
export const MAX_SPECIES = 15
export const SEARCH_DEBOUNCE_MS = 200
export const LIMIT_MESSAGE = 'You can add up to 15 species.'
export const NO_RESULTS_MESSAGE = 'No matching species.'
export const SEARCH_ERROR_MESSAGE = "Species search didn't work. Check your connection and try again."
export const UNAVAILABLE_MESSAGE = 'Species search is not available right now.'
export const MISSING_SPECIES_HELP = "Can't find a species? Mention it in the description."
/** `search_species` returns at most this many rows. */
export const SEARCH_RESULT_LIMIT = 10
export const MORE_MATCHES_MESSAGE = `Showing the first ${SEARCH_RESULT_LIMIT} matches. Type more to narrow.`

export interface SpeciesPickerProps {
  /** Ordered `species_id`s. The order is the order saved on the pin. */
  value: number[]
  onChange: (ids: number[]) => void
}

/** The outcome of the search for one trimmed query. Outcomes of other queries are not shown. */
type SearchState =
  | { query: string; status: 'loading' }
  | { query: string; status: 'error' }
  | { query: string; status: 'ready'; results: Species[] }

/**
 * Controlled picker for the species of a pin. Only existing species can be chosen (by id); there is
 * no free-text creation. Reusable in the future full create/edit form.
 */
export default function SpeciesPicker({ value, onChange }: SpeciesPickerProps) {
  const language = useFishLanguage()
  const backend = useSpeciesBackend()
  const [query, setQuery] = useState('')
  const [searchState, setSearch] = useState<SearchState | null>(null)
  const [known, setKnown] = useState<Record<number, Species>>({})
  const generation = useRef(0)
  const requested = useRef(new Set<number>())
  const inputRef = useRef<HTMLInputElement>(null)
  const chipsRef = useRef<HTMLOListElement>(null)
  const pendingFocus = useRef<string | null>(null)
  const noteId = useId()

  // Debounced search. Every query change bumps the generation, so an answer for an older query
  // (or one that arrives after unmount) is ignored.
  useEffect(() => {
    const counter = generation
    const mine = ++counter.current
    const q = query.trim()
    if (!backend || !q) return
    const timer = setTimeout(() => {
      setSearch({ query: q, status: 'loading' })
      backend.searchSpecies(q).then(
        (result) => {
          if (mine !== counter.current) return
          if (result.error || !result.species) {
            setSearch({ query: q, status: 'error' })
            return
          }
          const found = result.species
          setKnown((previous) => {
            const next = { ...previous }
            for (const s of found) next[s.id] = s
            return next
          })
          setSearch({ query: q, status: 'ready', results: found })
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
  const search = searchState && backend && searchState.query === query.trim() ? searchState : null

  // Names for ids that were not found through search (for example an initial value of an edit form).
  useEffect(() => {
    if (!backend) return
    for (const id of value) {
      if (known[id] || requested.current.has(id)) continue
      requested.current.add(id)
      backend.getSpecies(id).then(
        (result) => {
          const species = result.species
          if (species) setKnown((previous) => ({ ...previous, [species.id]: species }))
        },
        () => {},
      )
    }
  }, [backend, value, known])

  // Keep keyboard focus on the control that was used, also after a chip changes place or goes away.
  useEffect(() => {
    const target = pendingFocus.current
    if (!target) return
    pendingFocus.current = null
    const element =
      target === 'search'
        ? inputRef.current
        : chipsRef.current?.querySelector<HTMLElement>(`[data-focus-key="${target}"]:not([disabled])`)
    element?.focus()
  }, [value])

  const atLimit = value.length >= MAX_SPECIES

  function add(species: Species) {
    if (value.includes(species.id) || value.length >= MAX_SPECIES) return
    setKnown((previous) => ({ ...previous, [species.id]: species }))
    // Back to the initial state: no query, no results, no "no matches" note. Bumping the
    // generation makes a late answer for the old query ignored (the query effect also cancels the
    // pending debounce when the query changes).
    generation.current++
    setQuery('')
    setSearch(null)
    onChange([...value, species.id])
    pendingFocus.current = 'search'
    inputRef.current?.focus()
  }

  function remove(id: number) {
    pendingFocus.current = 'search'
    onChange(value.filter((v) => v !== id))
  }

  function move(index: number, delta: -1 | 1) {
    const target = index + delta
    if (target < 0 || target >= value.length) return
    const next = [...value]
    ;[next[index], next[target]] = [next[target], next[index]]
    // Focus the same direction button again; at either end only the opposite one is enabled.
    const canRepeat = delta === -1 ? target > 0 : target < next.length - 1
    const direction = canRepeat === (delta === -1) ? 'earlier' : 'later'
    pendingFocus.current = `${direction}-${value[index]}`
    onChange(next)
  }

  function onSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // Enter must not submit the surrounding form.
    if (event.key === 'Enter') event.preventDefault()
    if (event.key === 'ArrowDown') {
      const first = event.currentTarget.parentElement?.querySelector<HTMLElement>('.species-picker__results button')
      if (first) {
        event.preventDefault()
        first.focus()
      }
    }
  }

  function onResultsKeyDown(event: KeyboardEvent<HTMLUListElement>) {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button'))
    const index = buttons.indexOf(document.activeElement as HTMLElement)
    if (index < 0) return
    event.preventDefault()
    if (event.key === 'ArrowDown') buttons[Math.min(index + 1, buttons.length - 1)].focus()
    else if (index === 0) inputRef.current?.focus()
    else buttons[index - 1].focus()
  }

  const results =
    search?.status === 'ready' ? search.results.filter((s) => !value.includes(s.id)) : []

  let note: { text: string; error?: boolean } | null = null
  if (!backend) note = { text: UNAVAILABLE_MESSAGE, error: true }
  else if (atLimit) note = { text: LIMIT_MESSAGE }
  else if (search?.status === 'error') note = { text: SEARCH_ERROR_MESSAGE, error: true }
  else if (search?.status === 'ready' && results.length === 0) note = { text: NO_RESULTS_MESSAGE }

  const hasMore = !atLimit && search?.status === 'ready' && search.results.length >= SEARCH_RESULT_LIMIT

  return (
    <fieldset className="species-picker">
      <legend>Fish species (optional)</legend>
      {value.length > 0 && (
        <ol className="species-picker__chips" aria-label="Selected species" ref={chipsRef}>
          {value.map((id, index) => {
            const species = known[id]
            const name = species ? registerName(species,language) : `Species ${id}`
            return (
              <li key={id} className="species-picker__chip" data-species-id={id}>
                {species ? <FishCard species={species} size="compact" /> : <span>{name}</span>}
                <div className="species-picker__chip-actions">
                  <button
                    type="button"
                    className="species-picker__action"
                    data-focus-key={`earlier-${id}`}
                    aria-label={`Move ${name} earlier`}
                    disabled={index === 0}
                    onClick={() => move(index, -1)}
                  >
                    ‹
                  </button>
                  <button
                    type="button"
                    className="species-picker__action"
                    data-focus-key={`later-${id}`}
                    aria-label={`Move ${name} later`}
                    disabled={index === value.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    ›
                  </button>
                  <button
                    type="button"
                    className="species-picker__action"
                    aria-label={`Remove ${name}`}
                    onClick={() => remove(id)}
                  >
                    ×
                  </button>
                </div>
              </li>
            )
          })}
        </ol>
      )}
      <input
        ref={inputRef}
        type="search"
        className="species-picker__search"
        aria-label="Search fish species"
        aria-describedby={note ? noteId : undefined}
        placeholder="Search fish species"
        autoComplete="off"
        value={query}
        disabled={!backend || atLimit}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={onSearchKeyDown}
      />
      {note && (
        <p
          id={noteId}
          className={`species-picker__note${note.error ? ' species-picker__note--error' : ''}`}
          role="status"
        >
          {note.text}
        </p>
      )}
      <p className="species-picker__note">{MISSING_SPECIES_HELP}</p>
      {!atLimit && results.length > 0 && (
        <ul className="species-picker__results" aria-label="Matching species" onKeyDown={onResultsKeyDown}>
          {results.map((s) => (
            <li key={s.id}>
              <FishCard
                species={s}
                size="compact"
                showScientificName
                displayName={displayNameForSearchResult(s)}
                onSelect={() => add(s)}
              />
            </li>
          ))}
        </ul>
      )}
      {hasMore && (
        <p className="species-picker__note" role="status">
          {MORE_MATCHES_MESSAGE}
        </p>
      )}
    </fieldset>
  )
}
