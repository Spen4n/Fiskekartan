import { useId } from 'react'
import {
  commonName,
  initialFilters,
  regions,
  type CatalogueEntry,
  type FishLanguage,
  type Filters,
} from './catalogue'
import FishNameLanguage from './FishNameLanguage'
interface Props {
  entries: CatalogueEntry[]
  lang: FishLanguage
  filters: Filters
  change: (f: Filters) => void
  id: number | null
  open: (id: number) => void
  state: 'error' | 'loading' | 'ready'
  errorMessage?: string
  retry: () => void
  total: number
}
export default function CatalogueBrowser({
  entries,
  lang,
  filters,
  change,
  id,
  open,
  state,
  errorMessage,
  retry,
  total,
}: Props) {
  const title = useId()
  return (
    <nav className="fc-browser" aria-labelledby={title}>
      <h2 id={title}>Browse Species</h2>
      <label className="fc-search">
        Search fish
        <input
          type="search"
          value={filters.query}
          placeholder="Name or scientific name"
          onChange={(e) => change({ ...filters, query: e.target.value })}
        />
      </label>
      <div className="fc-filters">
        <label>
          Region
          <select
            value={filters.region}
            onChange={(e) => change({ ...filters, region: e.target.value as Filters['region'] })}
          >
            <option value="global">Global</option>
            {Object.entries(regions).map(([k, name]) => (
              <option key={k} value={k}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Water Type
          <select
            value={filters.water}
            onChange={(e) => change({ ...filters, water: e.target.value as Filters['water'] })}
          >
            <option value="both">Both</option>
            <option value="freshwater">Freshwater</option>
            <option value="saltwater">Saltwater</option>
          </select>
        </label>
      </div>
      <FishNameLanguage />
      {state === 'loading' ? (
        <p role="status">Loading species…</p>
      ) : state === 'error' ? (
        <p role="alert">
          {errorMessage ?? 'The species list could not be loaded.'} <button onClick={retry}>Try again</button>
        </p>
      ) : !total ? (
        <p role="status">No species profiles have been published yet.</p>
      ) : !entries.length ? (
        <div role="status">
          No species match these filters.{' '}
          <button onClick={() => change(initialFilters)}>Clear filters</button>
        </div>
      ) : (
        <ul className="fc-entries" aria-label="Fish species">
          {entries.map((s) => (
            <li key={s.species_id}>
              <button
                aria-current={id === s.species_id ? 'page' : undefined}
                onClick={() => open(s.species_id)}
              >
                <strong>{commonName(s, lang)}</strong>
                <i>{s.scientific_name}</i>
              </button>
            </li>
          ))}
        </ul>
      )}
    </nav>
  )
}
