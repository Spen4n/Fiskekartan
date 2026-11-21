import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import type { MapMouseEvent } from 'maplibre-gl'
import { useMapContext } from '../../components/MapContext'
import { FLOTET_V1 } from '../../pin-design/defaults'
import { useOwnDesign } from '../../pin-creator/OwnDesignContext'
import type { PermitRequired } from '../../supabase/backend'
import FishCard from '../../species/FishCard'
import FishCompendium from '../../species/FishCompendium'
import { useSpeciesBackend } from '../../species/SpeciesContext'
import type { Species } from '../../supabase/backend'
import PhotoViewer from '../gallery/PhotoViewer'
import PinPhotoRow from '../gallery/PinPhotoRow'
import PinVisibilityControl from '../gallery/PinVisibilityControl'
import { useOwnPins } from '../OwnPinsContext'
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

/**
 * Draws the signed-in user's own spots as 3D pins and shows an info card when one is clicked or
 * tapped. The renderer module (and Three.js) is loaded on first use, so the globe and main menu do
 * not pay for it. If the renderer cannot be created, nothing is drawn and the rest of the app works.
 */
export default function PinLayer() {
  const { map, mapView } = useMapContext()
  const flat = useFlatMapMode(map)
  const { pins } = useOwnPins()
  const { design: ownDesign } = useOwnDesign()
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
    () =>
      pins.map((p) => ({
        id: p.id,
        lng: p.longitude,
        lat: p.latitude,
        // Normal pins show the user's own design (Requirement 8.5). Only own pins are listed, so
        // get_pin_owner_info (other users' designs) is not needed yet.
        // TODO: a favourite copy must show the design snapshot stored with the copy (Requirement 8.6);
        // until that is read, copies keep Flötet. Do not use the personal design for them.
        design: p.pinType === 'normal' ? ownDesign : FLOTET_V1,
        isPrivate: p.visibility === 'private',
        popularity: 0,
      })),
    [pins, ownDesign],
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
      const p = pins.find((x) => x.id === id)
      return p
        ? { name: p.name, permitRequired: p.permitRequired, visibility: p.visibility, pinType: p.pinType }
        : undefined
    },
    [pins],
  )

  // Click on a pin: mouse opens the popup; touch shows the preview first and the second tap opens
  // the popup. A click elsewhere closes the preview. Placement mode owns clicks.
  useEffect(() => {
    if (!map || !renderer || !active) return
    const onClick = (event: MapMouseEvent) => {
      if (placingRef.current) return
      const hit = renderer.pickPin(event.point)
      setHovered(null)
      if (!hit) {
        setSelected(null)
      } else if (pointerTypeRef.current === 'touch' && selectedRef.current?.id !== hit.id) {
        setSelected(hit)
      } else {
        setSelected(null)
        openPinPopup(hit.id, pinKnown(hit.id))
      }
    }
    const onMoveStart = () => {
      setSelected(null)
      setHovered(null)
    }
    map.on('click', onClick)
    map.on('movestart', onMoveStart)
    return () => {
      map.off('click', onClick)
      map.off('movestart', onMoveStart)
    }
  }, [map, renderer, active, openPinPopup, pinKnown])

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
      if (hit && pointerTypeRef.current !== 'touch') {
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
  }, [map, renderer, active, placing])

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
  const selectedId = shownHit?.id ?? null
  useEffect(() => {
    if (!speciesBackend || selectedId === null) return
    let current = true
    speciesBackend.listPinSpecies(selectedId).then(
      (result) => {
        if (current && !result.error && result.species) setPinSpecies({ pinId: selectedId, species: result.species })
      },
      () => {},
    )
    return () => {
      current = false
    }
  }, [speciesBackend, selectedId])

  const compendium =
    compendiumSpeciesId !== null ? (
      <FishCompendium initialSpeciesId={compendiumSpeciesId} onClose={closeCompendium} />
    ) : null
  const pin = shownHit ? pins.find((p) => p.id === shownHit.id) : undefined
  if (!shownHit || !pin) return compendium
  const isHover = selected === null
  const shownSpecies = pinSpecies && pinSpecies.pinId === pin.id ? pinSpecies.species : []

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
      {/* The click handler is a tap convenience; the Open button is the keyboard path. */}
      <div
        className={isHover ? 'pin-info pin-info--hover' : 'pin-info'}
        role="dialog"
        aria-label="Fishing spot"
        style={style}
        onClick={openFromCard}
      >
        <h2 className="pin-info__title">{pin.name}</h2>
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
            <PinVisibilityControl key={`visibility-${pin.id}`} pin={pin} />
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
