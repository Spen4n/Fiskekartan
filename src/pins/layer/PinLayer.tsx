import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import type { MapMouseEvent, MapTouchEvent } from 'maplibre-gl'
import { useMapContext } from '../../components/MapContext'
import { useOwnDesign } from '../../pin-creator/OwnDesignContext'
import type { PermitRequired } from '../../supabase/backend'
import FishCard from '../../species/FishCard'
import FishCompendium from '../../species/FishCompendium'
import { useSpeciesBackend } from '../../species/SpeciesContext'
import type { Species } from '../../supabase/backend'
import PhotoViewer from '../gallery/PhotoViewer'
import PinPhotoRow from '../gallery/PinPhotoRow'
import PinVisibilityControl from '../gallery/PinVisibilityControl'
import MapSpotMenu from '../zones/MapSpotMenu'
import ClusterBadges from '../zones/ClusterBadges'
import ZonePanel from '../zones/ZonePanel'
import type { MapSpot, MapZone, MapZonesBackend } from '../zones/mapZonesApi'
import type { ZoneFrame } from '../zones/useMapZones'
import { useClusterActions } from '../zones/useClusterActions'
import { usePlacementState } from '../placement/PlacementStateContext'
import type { PinHit, PinRenderer, RenderPin } from '../renderer/PinRenderer'
import { usePinPopup } from '../popup/PinPopupContext'
import { useFlatMapMode } from './flatMapMode'
import '../pins.css'

/** Hover must rest on a pin this long before the small preview appears (no loading while sweeping the map). */
const HOVER_PREVIEW_DELAY_MS = 250

const PERMIT_TEXT: Record<PermitRequired, string> = {
  yes: 'Yes',
  no: 'No',
  unknown: "Don't know",
}

/** The card sits above the pin; below it when there is no room above. */
const CARD_MIN_SPACE_ABOVE = 150
const CARD_GAP = 10
const EMPTY_ZONES: MapZone[] = []

/** Draws server-selected representatives with the existing Three.js renderer. */
export default function PinLayer({ frame, backend, filter, onFilterChange }: {
  frame: ZoneFrame | null; backend: MapZonesBackend | null; filter: number
  onFilterChange?: (filter: number) => void
}) {
  const { map, mapView } = useMapContext()
  const flat = useFlatMapMode(map)
  const zones = frame?.zones ?? EMPTY_ZONES
  const { design: ownDesign, status: designStatus } = useOwnDesign()
  const { placing } = usePlacementState()
  const [renderer, setRenderer] = useState<PinRenderer | null>(null)
  // `selected` is the touch preview (interactive card); `hovered` is the desktop hover preview.
  const [selected, setSelected] = useState<PinHit | null>(null)
  const [hovered, setHovered] = useState<PinHit | null>(null)
  const selectedRef = useRef<PinHit | null>(null)
  const pointerTypeRef = useRef('mouse')
  const { openPinPopup } = usePinPopup()
  const speciesBackend = useSpeciesBackend()
  const [pinSpecies, setPinSpecies] = useState<{ pinId: string; species: Species[] } | null>(null)
  // Species opened from the card; the Fish Compendium shows their detail.
  const [compendiumSpeciesId, setCompendiumSpeciesId] = useState<number | null>(null)
  const closeCompendium = useCallback(() => setCompendiumSpeciesId(null), [])
  // Photo opened larger from the card's thumbnail row.
  const [viewerUrl, setViewerUrl] = useState<string | null>(null)
  const closeViewer = useCallback(() => setViewerUrl(null), [])
  const placingRef = useRef(placing)
  const failureLogged = useRef(false)
  const active = Boolean(renderer) && flat && mapView
  const { area, close: closeArea, press: pressArea, zoom: zoomArea } = useClusterActions(map, frame, flat && mapView && !placing)
  const byId = useMemo(() => new Map(zones.map(z => [z.spot.id, z])), [zones])


  useEffect(() => {
    placingRef.current = placing
  }, [placing])
  useEffect(() => {
    selectedRef.current = selected
  }, [selected])

  // Remember whether the last press was touch (a tap shows the preview first; a mouse click opens the popup).
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      pointerTypeRef.current = event.pointerType || 'mouse'
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => document.removeEventListener('pointerdown', onPointerDown, true)
  }, [])

  // Create the renderer once the map exists; dispose it with the map.
  useEffect(() => {
    if (!map) return
    let cancelled = false
    let created: PinRenderer | null = null
    const fail = (error: unknown) => {
      created?.dispose()
      created = null
      if (!failureLogged.current) {
        failureLogged.current = true
        console.error('3D pins are unavailable:', error)
      }
    }
    import('../renderer/PinRenderer').then(
      ({ createPinRenderer }) => {
        if (cancelled) return
        try {
          created = createPinRenderer()
          created.attach(map)
          setRenderer(created)
        } catch (error) {
          fail(error)
        }
      },
      fail,
    )
    return () => {
      cancelled = true
      created?.dispose()
      created = null
      setRenderer(null)
    }
  }, [map])

  const renderPins = useMemo<RenderPin[]>(
    () => zones.map(({ spot }) => ({
      id: spot.id, lng: spot.longitude, lat: spot.latitude,
      design: spot.isOwn && spot.pinType === 'normal' && designStatus === 'ready' ? ownDesign : spot.design,
      isPrivate: spot.visibility === 'private', popularity: spot.popularity,
    })),
    [zones, ownDesign, designStatus],
  )

  // Feed pins and the enabled state to the renderer.
  useEffect(() => {
    if (!renderer) return
    if (active) {
      renderer.setPins(renderPins)
      renderer.setEnabled(true)
    } else {
      renderer.setEnabled(false)
      renderer.setPins([])
    }
  }, [renderer, active, renderPins])

  // The card only exists while pins are shown and no placement is going on.
  if (selected && (!active || placing)) setSelected(null)
  if (hovered && (!active || placing)) setHovered(null)
  if (!selected && viewerUrl !== null) setViewerUrl(null)

  const pinKnown = useCallback(
    (id: string) => {
      const p = byId.get(id)?.spot
      return p?.isOwn
        ? { name: p.name, permitRequired: p.permitRequired, visibility: p.visibility, pinType: p.pinType }
        : undefined
    },
    [byId],
  )

  // Click on a pin: mouse opens the popup; touch shows the preview first and the second tap opens
  // the popup. A click elsewhere closes the preview. Placement mode owns clicks.
  useEffect(() => {
    if (!map || !renderer || !active) return
    const onClick = (event: MapMouseEvent) => {
      if (placingRef.current) return
      const hit = renderer.pickPin(event.point)
      setHovered(null)
      const z = hit && byId.get(hit.id)
      if (!hit || !z) {
        closeArea()
        setSelected(null)
      } else if (z.total > 1) {
        setSelected(null)
        pressArea(z)
      } else if (pointerTypeRef.current === 'touch' && selectedRef.current?.id !== hit.id) {
        setSelected(hit)
      } else {
        setSelected(null)
        openPinPopup(hit.id, pinKnown(hit.id))
      }
    }
    const onDouble = (e: MapMouseEvent) => {
      const hit = renderer.pickPin(e.point)
      const z = hit && byId.get(hit.id)
      if (!z || placingRef.current) return
      e.preventDefault()
      if (z.total > 1) zoomArea(z)
    }
    const onTouchStart = (e: MapTouchEvent) => {
      if (!placingRef.current && e.points.length === 1 && renderer.pickPin(e.point)) e.preventDefault()
    }
    const onMoveStart = () => {
      closeArea()
      setSelected(null)
      setHovered(null)
    }
    map.on('touchstart', onTouchStart)
    map.on('dblclick', onDouble)
    map.on('click', onClick)
    map.on('movestart', onMoveStart)
    return () => {
      map.off('touchstart', onTouchStart)
      map.off('dblclick', onDouble)
      map.off('click', onClick)
      map.off('movestart', onMoveStart)
    }
  }, [map, renderer, active, openPinPopup, pinKnown, byId, closeArea, pressArea, zoomArea])

  // Desktop: pointer cursor and, after a short rest, the small hover preview (mousemove, throttled
  // with requestAnimationFrame).
  useEffect(() => {
    if (!map || !renderer || !active || placing) return
    const canvas = map.getCanvas()
    let raf = 0
    let last: { x: number; y: number } | null = null
    let shown = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let pendingId: string | null = null
    const apply = () => {
      raf = 0
      if (!last) return
      const hit = renderer.pickPin(last)
      const over = hit !== null
      if (over !== shown) {
        shown = over
        canvas.style.cursor = over ? 'pointer' : ''
      }
      if (hit && byId.get(hit.id)?.total === 1 && pointerTypeRef.current !== 'touch') {
        if (pendingId !== hit.id) {
          pendingId = hit.id
          if (timer) clearTimeout(timer)
          timer = setTimeout(() => setHovered(hit), HOVER_PREVIEW_DELAY_MS)
        }
      } else if (pendingId !== null) {
        pendingId = null
        if (timer) clearTimeout(timer)
        setHovered(null)
      }
    }
    const onMove = (event: MapMouseEvent) => {
      last = event.point
      if (!raf) raf = requestAnimationFrame(apply)
    }
    map.on('mousemove', onMove)
    return () => {
      map.off('mousemove', onMove)
      if (raf) cancelAnimationFrame(raf)
      if (timer) clearTimeout(timer)
      if (shown) canvas.style.cursor = ''
    }
  }, [map, renderer, active, placing, byId])

  // Escape closes the card (an open Fish Compendium takes the Escape first).
  const cardOpen = selected !== null
  const compendiumOpen = compendiumSpeciesId !== null || viewerUrl !== null
  useEffect(() => {
    if (!cardOpen || compendiumOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelected(null)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [cardOpen, compendiumOpen])

  // Species of the open card, loaded when it opens. A response for another pin is ignored.
  const shownHit = selected ?? hovered
  const selectedZone = shownHit ? byId.get(shownHit.id) : undefined
  const previewZone = selectedZone?.total === 1 ? selectedZone : undefined
  const ownId = previewZone?.spot.isOwn ? previewZone.spot.id : null
  const [publicPreview, setPublicPreview] = useState<{
    hit: PinHit; frame: ZoneFrame; spot: MapSpot; species: Species[]
  } | null>(null)
  // A hover or first touch is a new read. A marker from an earlier authorized
  // viewport must not reveal a spot that has since become private.
  useEffect(() => {
    if (!shownHit || !previewZone || previewZone.spot.isOwn || !frame || !backend) return
    const request = new AbortController()
    backend.detail(frame.cells, filter, previewZone.zone, null, request.signal).then(page => {
      if (request.signal.aborted || page.total !== 1 || page.leader?.id !== shownHit.id ||
          page.leader.visibility !== 'public') return
      setPublicPreview({ hit: shownHit, frame, spot: page.leader, species: page.species })
    }, () => {})
    return () => request.abort()
  }, [shownHit, previewZone, frame, backend, filter])
  useEffect(() => {
    if (!speciesBackend || ownId === null) return
    let current = true
    speciesBackend.listPinSpecies(ownId).then(
      (result) => {
        if (current && !result.error && result.species) setPinSpecies({ pinId: ownId, species: result.species })
      },
      () => {},
    )
    return () => {
      current = false
    }
  }, [speciesBackend, ownId])

  const compendium =
    compendiumSpeciesId !== null ? (
      <FishCompendium initialSpeciesId={compendiumSpeciesId} onClose={closeCompendium} />
    ) : null
  const fresh = publicPreview?.hit === shownHit && publicPreview.frame === frame ? publicPreview : null
  const pin = ownId ? previewZone?.spot : fresh?.spot
  const clusterUI = flat && mapView && map && !placing && <>
    {backend && <MapSpotMenu zones={zones} filter={filter} onFilterChange={onFilterChange}
      onChoose={z => {
        setSelected(null)
        setHovered(null)
        if (z.total > 1) pressArea(z, true)
        else openPinPopup(z.spot.id, pinKnown(z.spot.id))
      }} />}
    {active && <ClusterBadges map={map} zones={zones} press={pressArea} zoom={zoomArea} />}
    {area !== null && frame && backend && <ZonePanel key={area} frame={frame} zone={area} filter={filter}
      backend={backend} onClose={closeArea} onOpen={id => { closeArea(); openPinPopup(id) }} />}
  </>
  if (!shownHit || !pin || area !== null) return <>{clusterUI}{compendium}</>
  const isHover = selected === null
  const shownSpecies = fresh?.species ?? (pinSpecies?.pinId === pin.id ? pinSpecies.species : [])

  const above = shownHit.y - shownHit.height >= CARD_MIN_SPACE_ABOVE
  const style = above
    ? { left: shownHit.x, top: shownHit.y - shownHit.height - CARD_GAP, transform: 'translate(-50%, -100%)' }
    : { left: shownHit.x, top: shownHit.y + CARD_GAP, transform: 'translateX(-50%)' }

  // Touch: tapping the card (not one of its buttons) opens the popup, like its Open button.
  const openFromCard = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (isHover || (event.target as Element).closest('button, a, input')) return
    setSelected(null)
    openPinPopup(pin.id, pinKnown(pin.id))
  }

  return (
    <>
      {clusterUI}
      {/* The click handler is a tap convenience; the Open button is the keyboard path. */}
      <div
        className={isHover ? 'pin-info pin-info--hover' : 'pin-info'}
        role="dialog"
        aria-label="Fishing spot"
        style={style}
        onClick={openFromCard}
      >
        <h2 className="pin-info__title">{pin.name}</h2>
        {pin.creator && <p className="pin-info__row">By {pin.creator}</p>}
        <p className="pin-info__row">Fishing permit: {PERMIT_TEXT[pin.permitRequired]}</p>
        <PinPhotoRow key={`photos-${pin.id}`} pinId={pin.id} onOpen={setViewerUrl} />
        {shownSpecies.length > 0 && (
          <ul className="pin-info__species" aria-label="Fish species">
            {shownSpecies.map((s) => (
              <li key={s.id}>
                <FishCard species={s} size="compact" onSelect={setCompendiumSpeciesId} />
              </li>
            ))}
          </ul>
        )}
        {!isHover && (
          <>
            {pin.isOwn && <PinVisibilityControl key={`visibility-${pin.id}`} pin={pin} />}
            <div className="pin-form__actions">
              <button
                type="button"
                className="pin-panel__button"
                onClick={() => {
                  setSelected(null)
                  openPinPopup(pin.id, pinKnown(pin.id))
                }}
              >
                Open
              </button>
              <button type="button" className="pin-panel__button" onClick={() => setSelected(null)}>
                Close
              </button>
            </div>
          </>
        )}
      </div>
      {viewerUrl !== null && <PhotoViewer url={viewerUrl} onClose={closeViewer} />}
      {compendium}
    </>
  )
}
