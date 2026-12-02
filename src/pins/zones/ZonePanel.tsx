import { useFishLanguage, registerName } from '../../species/fishLanguage'
import { useEffect, useId, useRef, useState } from 'react'
import FishCard from '../../species/FishCard'
import HoverRow from '../preview/HoverRow'
import PinThumb from '../preview/PinThumb'
import type { PinDesign } from '../../pin-design/types'
import PinSpeciesFlow from '../popup/PinSpeciesFlow'
import PinSlot3D from '../popup/PinSlot3D'
import type { ZoneFrame } from './useMapZones'
import type { MapZonesBackend, ZonePage } from './mapZonesApi'

interface Props {
  backend: MapZonesBackend
  frame: ZoneFrame
  filter: number
  zone: number
  onOpen(id: string): void
  onClose(): void
}

export default function ZonePanel({ backend, frame, filter, zone, onOpen, onClose }: Props) {
  const [cursors, setCursors] = useState<(string | null)[]>([null])
  const after = cursors[cursors.length - 1]
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{ frame: ZoneFrame; after: string | null; page: ZonePage | null } | null>(null)
  const [fish, setFish] = useState<number | null>(null)
  const [speciesOpen, setSpeciesOpen] = useState(false)
  const speciesRegion = useId()
  const close = useRef<HTMLButtonElement>(null)
  const page = result?.frame === frame && result.after === after ? result.page : undefined
  useEffect(() => { close.current?.focus() }, [])
  useEffect(() => {
    const controller = new AbortController()
    backend.detail(frame.cells, filter, zone, after, controller.signal).then(page => {
      if (!controller.signal.aborted) setResult({ frame, after, page })
    }, () => {
      if (!controller.signal.aborted) setResult({ frame, after, page: null })
    })
    return () => controller.abort()
  }, [backend, frame, filter, zone, after, attempt])
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (fish !== null) setFish(null)
        else onClose()
      }
    }
    document.addEventListener('keydown', escape)
    return () => document.removeEventListener('keydown', escape)
  }, [onClose, fish])

  const [designs, setDesigns] = useState<{ page: ZonePage; map: Map<string, PinDesign> } | null>(null)
  useEffect(() => {
    if (!page || !backend.designs) return
    const controller = new AbortController()
    backend.designs(page.spots.map(s => s.id), controller.signal).then(map => {
      if (!controller.signal.aborted) setDesigns({ page, map })
    }, () => {})
    return () => controller.abort()
  }, [backend, page])
  const spotDesigns = page && designs?.page === page ? designs.map : undefined

  const locale = document.documentElement.lang.toLowerCase().startsWith('sv') ? 'sv' : 'en'
  const language = useFishLanguage()
  const unique = new Map(page?.species.map(s => [s.id, s]))
  const species = [...unique.values()].sort((a, b) => registerName(a,language).localeCompare(registerName(b,language), language) || a.id - b.id)
  const openFish = fish === null ? null : (unique.get(fish) ?? null)
  const count = species.length
  const heading = locale === 'sv' ? `Fiskar i området (${count} ${count === 1 ? 'art' : 'arter'})`
    : `Fish in This Area (${count} species)`
  return <section className="pin-panel zone-panel" role="dialog" aria-label="Fishing area">
    <button className="pin-panel__button zone-panel__close" ref={close} onClick={onClose}>Close</button>
    <h2 className="pin-panel__title">Fishing area</h2>
    {page === undefined ? <p role="status">Loading fishing spots…</p> :
      page === null ? <p role="alert">This area could not be loaded. <button className="pin-panel__button" onClick={() => {
        setResult(null)
        setAttempt(n => n + 1)
      }}>Retry</button></p> :
      !page.leader ? <p>No fishing spots available in this area.</p> :
      openFish ? <PinSpeciesFlow key={openFish.id} species={openFish} onBack={() => setFish(null)} backLabel="Back to area" returnFocusSelector={`.zone-panel [data-species-target="${openFish.id}"]`} /> :
      <>
        <div className="zone-panel__leader">
          <div className="zone-panel__model"><PinSlot3D design={page.leader.design} /></div>
          <div><strong>{page.leader.name}</strong><p>{page.total} fishing spots</p></div>
        </div>
        <h3><button type="button" className="zone-panel__disclosure" aria-expanded={speciesOpen}
          aria-controls={speciesRegion} onClick={() => setSpeciesOpen(open => !open)}>
          {heading}<span aria-hidden="true">{speciesOpen ? '▴' : '▾'}</span>
        </button></h3>
        <div id={speciesRegion} className="zone-panel__fish-scroll" hidden={!speciesOpen}>
          {speciesOpen && (count ? <ul className="zone-panel__species">{species.map(s => <li key={s.id}>
            <FishCard species={s} size="compact" layout="stacked" onSelect={setFish} illustrated />
          </li>)}</ul> : <p>{locale === 'sv' ? 'Inga fiskarter rapporterade på offentliga platser i området.'
            : 'No species reported on public spots in this area.'}</p>)}
        </div>
        <h3>Fishing spots</h3>
        <ul className="zone-panel__spots">{page.spots.map(p => <HoverRow key={p.id} pin={p}>
          <button className="pin-list__item" onClick={() => onOpen(p.id)}>
            <PinThumb design={spotDesigns?.get(p.id)} />
            <span className="pin-thumb-label">{p.name}{p.isOwn && p.visibility === 'private' ? ' · Private' : ''}</span>
          </button>
        </HoverRow>)}</ul>
        <div className="pin-form__actions">
          {cursors.length > 1 && <button className="pin-panel__button" onClick={() => setCursors(xs => xs.slice(0,-1))}>Previous</button>}
          {page.next && <button className="pin-panel__button" onClick={() => setCursors(xs => [...xs, page.next])}>Next</button>}
        </div>
      </>}
  </section>
}
