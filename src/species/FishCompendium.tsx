import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useIsMobile } from '../hooks/useIsMobile'
import { useSpeciesBackend } from './SpeciesContext'
import { useSpeciesNavigation } from './useSpeciesNavigation'
import SpeciesDetail from './SpeciesDetail'
import { CatalogueAccessError, filterCatalogue, initialFilters, type CatalogueReader } from './catalogue'
import { useFishLanguage } from './fishLanguage'
import CatalogueBrowser from './CatalogueBrowser'
import CompendiumProfile from './CompendiumProfile'
import './compendium.css'

type Reading<T> = { status: 'ready'; data: T } | { status: 'error'; message?: string } | { status: 'loading' }
function useRead<T>(load: (signal: AbortSignal) => Promise<T>) {
  const [retry, setRetry] = useState(0)
  const [result, setResult] = useState<{ load: typeof load; retry: number; state: Reading<T> }>()
  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setResult({ load, retry, state: { status: 'ready', data } })
      },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          const message = error instanceof CatalogueAccessError ? error.message : undefined
          setResult({ load, retry, state: { status: 'error', message } })
        }
      }
    )
    return () => controller.abort()
  }, [load, retry])
  return {
    state: result?.load === load && result.retry === retry ? result.state : ({ status: 'loading' } as const),
    retry: () => setRetry((n) => n + 1),
  }
}
function Article({ id, reader }: { id: number; reader: CatalogueReader | null }) {
  const lang = useFishLanguage()
  const fetchProfile = useCallback(
    (signal: AbortSignal) => reader?.profile(id, signal) ?? Promise.resolve(null),
    [reader, id]
  )
  const { state, retry } = useRead(fetchProfile)
  if (state.status === 'error')
    return (
      <div className="fc-message" role="alert">
        {state.message ?? 'The species profile could not be loaded.'} <button onClick={retry}>Try again</button>
      </div>
    )
  if (state.status === 'loading')
    return (
      <p className="fc-message" role="status">
        Loading species profile…
      </p>
    )
  if (!state.data)
    return (
      <div className="fc-message">
        <SpeciesDetail speciesId={id} />
      </div>
    )
  return (
    <CompendiumProfile
      key={id + ':' + state.data.revision}
      profile={state.data}
      lang={lang}
      artworkBase={reader?.artworkBase}
    />
  )
}

export interface FishCompendiumProps {
  onClose: () => void
  initialSpeciesId?: number
  closeLabel?: string
  returnFocusSelector?: string
  reader?: CatalogueReader
  editorial?: boolean
}

export default function FishCompendium({
  onClose,
  initialSpeciesId,
  closeLabel = 'Close',
  returnFocusSelector,
  reader: provided,
  editorial = false,
}: FishCompendiumProps) {
  const backend = useSpeciesBackend()
  const reader = provided ?? backend?.catalogue ?? null
  const nav = useSpeciesNavigation(initialSpeciesId)
  const id = nav.view.kind === 'detail' ? nav.view.speciesId : null
  const lang = useFishLanguage()
  const mobile = useIsMobile()
  const [showBrowse, setBrowse] = useState<boolean | null>(null)
  const open = showBrowse ?? (id === null && !mobile)
  const [filters, setFilters] = useState(initialFilters)
  const root = useRef<HTMLDivElement>(null),
    scroller = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLElement | null>(null)
  const toggle = useRef<HTMLButtonElement>(null),
    sidebarId = useId()
  const getIndex = useCallback(
    (signal: AbortSignal) =>
      reader ? reader.list(signal) : Promise.reject(new Error('Catalogue unavailable')),
    [reader]
  )
  const { state, retry } = useRead(getIndex)
  const matches = useMemo(
    () =>
      state.status === 'ready'
        ? filterCatalogue(state.data, lang, filters.query, filters.region, filters.water)
        : [],
    [state, lang, filters]
  )
  const at = matches.findIndex((s) => s.species_id === id)
  useLayoutEffect(() => {
    const panel = root.current
    const active = document.activeElement
    if (active instanceof HTMLElement && active !== document.body && !panel?.contains(active))
      opener.current = active
    panel?.focus()
    return () => {
      requestAnimationFrame(() => {
        if (panel?.isConnected || document.querySelector('[data-compendium-dialog]')) return
        const fallback = returnFocusSelector && document.querySelector<HTMLElement>(returnFocusSelector)
        if (fallback) fallback.focus()
        else if (opener.current?.isConnected) opener.current.focus()
      })
    }
  }, [returnFocusSelector])
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0
  }, [id])
  useEffect(() => {
    if (showBrowse && (mobile || id !== null))
      root.current?.querySelector<HTMLInputElement>('.fc-search input')?.focus()
  }, [showBrowse, mobile, id])
  const closeBrowse = useCallback(() => {
    setBrowse(false)
    toggle.current?.focus()
  }, [])
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopImmediatePropagation()
        if (open && (mobile || id !== null)) closeBrowse()
        else onClose()
      } else if (e.key === 'Tab' && root.current) {
        const focusable = Array.from(
          root.current.querySelectorAll<HTMLElement>(
            'button:not(:disabled),select,input,[href],summary,[tabindex="0"]'
          )
        ).filter(
          (el) =>
            el.tabIndex >= 0 &&
            !el.closest('[hidden],[inert]') &&
            (el.tagName === 'SUMMARY' || !el.closest('details:not([open])'))
        )
        const fullscreen = document.querySelector<HTMLElement>('[data-global-control]')
        if (fullscreen) focusable.push(fullscreen)
        const active = focusable.indexOf(document.activeElement as HTMLElement)
        const next = e.shiftKey
          ? active <= 0
            ? focusable.length - 1
            : active - 1
          : (active + 1) % focusable.length
        if (focusable[next]) {
          e.preventDefault()
          focusable[next].focus()
        }
      }
    }
    document.addEventListener('keydown', handle, true)
    return () => document.removeEventListener('keydown', handle, true)
  }, [open, id, mobile, onClose, closeBrowse])
  const select = (next: number) => {
    nav.openSpecies(next)
    setBrowse(false)
    toggle.current?.focus()
  }
  const overlay = open && (mobile || id !== null)
  return createPortal(
    <div
      className="fc-book"
      role="dialog"
      aria-label="Fish Compendium"
      aria-modal="true"
      data-compendium-dialog=""
      data-intro={id === null}
      data-browse={open}
      ref={root}
      tabIndex={-1}
    >
      <div className="fc-controls">
        <button
          type="button"
          ref={toggle}
          aria-expanded={open}
          aria-controls={sidebarId}
          onClick={() => setBrowse(!open)}
        >
          <span aria-hidden="true">☰</span> Browse Species
        </button>
        {editorial && (
          <span className="fc-draft">
            <span>Editorial preview</span> <span>Unpublished</span>
          </span>
        )}
        <button className="fc-close" aria-label={closeLabel} title={closeLabel} onClick={onClose}>
          <span aria-hidden="true">×</span>
        </button>
      </div>
      <div className="fc-content">
        {overlay && (
          <button
            className="fc-scrim"
            aria-label="Dismiss species browser"
            tabIndex={-1}
            onClick={closeBrowse}
          />
        )}
        <div hidden={!open} id={sidebarId} className="fc-drawer">
          {open && (
            <CatalogueBrowser
              entries={matches}
              lang={lang}
              filters={filters}
              change={setFilters}
              id={id}
              open={select}
              state={state.status}
              errorMessage={state.status === 'error' ? state.message : undefined}
              retry={retry}
              total={state.status === 'ready' ? state.data.length : 0}
            />
          )}
        </div>
        <div
          className="fc-page"
          ref={scroller}
          inert={overlay}
          role="region"
          aria-label={id === null ? 'Introduction' : 'Species profile'}
          tabIndex={id === null ? -1 : 0}
        >
          {id !== null && (
            <nav className="fc-turn" aria-label="Species navigation">
              <button
                type="button"
                aria-label="Previous"
                title="Previous"
                disabled={at <= 0}
                onClick={() => nav.openSpecies(matches[at - 1].species_id)}
              >
                <span className="fc-arrow" aria-hidden="true">
                  ‹
                </span>
                <span className="fc-turn-label">Previous</span>
              </button>
              {at >= 0 && (
                <span className="fc-position" aria-live="polite" aria-atomic="true">
                  {at + 1} of {matches.length}
                </span>
              )}
              <button
                type="button"
                aria-label="Next"
                title="Next"
                disabled={at < 0 || at === matches.length - 1}
                onClick={() => nav.openSpecies(matches[at + 1].species_id)}
              >
                <span className="fc-turn-label">Next</span>
                <span className="fc-arrow" aria-hidden="true">
                  ›
                </span>
              </button>
            </nav>
          )}
          {id === null ? (
            <main className="fc-atlantis">
              <div className="fc-introduction">
                <div className="fc-rule" aria-hidden="true" />
                <h1>Fish Compendium</h1>
                <p>
                  Explore fish in their natural habitats. Browse the collection by region or water type, or
                  search for a species by name.
                </p>
                {!open && (
                  <button className="fc-intro-action" onClick={() => setBrowse(true)}>
                    Browse the collection <span aria-hidden="true">→</span>
                  </button>
                )}
              </div>
            </main>
          ) : (
            <Article key={id} id={id} reader={reader} />
          )}
        </div>
      </div>
    </div>,
    document.body
  )
}
