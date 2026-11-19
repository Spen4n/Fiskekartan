import { useCallback, useEffect, useRef, useState } from 'react'
import type { Map as MapLibreMap, MapMouseEvent } from 'maplibre-gl'
import { normalizePosition } from '../forms/validation'
import { isFlatMapMode } from '../layer/flatMapMode'

/** A pointer that moved further than this between press and click was a drag, not a tap. */
const CLICK_SLOP_PX = 5

export interface ContextMenuState {
  /** Viewport position of the right-click. */
  x: number
  y: number
  latitude: number
  longitude: number
}

export interface Draft {
  latitude: number
  longitude: number
}

export interface PinPlacement {
  /** Placement mode: the next map click or tap picks the position. */
  placing: boolean
  menu: ContextMenuState | null
  /** The chosen position; while set, the create form is open. */
  draft: Draft | null
  startPlacing(): void
  cancelPlacing(): void
  closeMenu(): void
  /** Opens the create form at the right-clicked position and closes the menu. */
  openFormAtMenu(): void
  closeDraft(): void
}

/**
 * Placement state machine for new fishing spots.
 *
 * - Right-click (mouse only) opens a context menu; choosing its item sets the draft.
 * - Placement mode (started by the + button) turns the next click or tap into the draft.
 *   There is no long-press placement, and plain clicks outside placement mode do nothing.
 * - Placement happens only in Flat_Map_Mode. If the zoom drops below it during placement mode,
 *   the mode is cancelled, so a spot is never placed below zoom PROJECTION_TRANSITION_END.
 */
export function usePinPlacement(map: MapLibreMap | null, flat: boolean): PinPlacement {
  const [placing, setPlacing] = useState(false)
  const [menu, setMenu] = useState<ContextMenuState | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const draggedRef = useRef(false)
  const downRef = useRef<{ x: number; y: number } | null>(null)
  const pointerTypeRef = useRef('mouse')
  const draftOpenRef = useRef(false)

  useEffect(() => {
    draftOpenRef.current = draft !== null
  }, [draft])

  // A mode that is only valid in Flat_Map_Mode ends when the map leaves it.
  const activePlacing = placing && flat
  const activeMenu = menu
  if (!flat && placing) setPlacing(false)

  // Remember the last pointer press (drag guard) and whether it was touch.
  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      draggedRef.current = false
      downRef.current = { x: event.clientX, y: event.clientY }
      pointerTypeRef.current = event.pointerType || 'mouse'
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => document.removeEventListener('pointerdown', onPointerDown, true)
  }, [])

  useEffect(() => {
    if (!map) return
    const onDragStart = () => {
      draggedRef.current = true
    }
    const onContextMenu = (event: MapMouseEvent) => {
      // A touch long-press can also raise `contextmenu`; long-press placement is not offered.
      if (pointerTypeRef.current === 'touch') return
      if (draftOpenRef.current) return
      const original = event.originalEvent as MouseEvent | undefined
      original?.preventDefault?.()
      const { latitude, longitude } = normalizePosition(event.lngLat.lng, event.lngLat.lat)
      setPlacing(false)
      setMenu({
        x: original?.clientX ?? event.point?.x ?? 0,
        y: original?.clientY ?? event.point?.y ?? 0,
        latitude,
        longitude,
      })
    }
    const onMoveStart = () => setMenu(null)
    map.on('dragstart', onDragStart)
    map.on('contextmenu', onContextMenu)
    map.on('movestart', onMoveStart)
    return () => {
      map.off('dragstart', onDragStart)
      map.off('contextmenu', onContextMenu)
      map.off('movestart', onMoveStart)
    }
  }, [map])

  // Placement mode: the next click picks the position. Crosshair cursor while waiting.
  useEffect(() => {
    if (!map || !activePlacing) return
    const onClick = (event: MapMouseEvent) => {
      if (draggedRef.current) return
      const original = event.originalEvent as MouseEvent | undefined
      const down = downRef.current
      if (
        original &&
        typeof original.clientX === 'number' &&
        down &&
        Math.hypot(original.clientX - down.x, original.clientY - down.y) > CLICK_SLOP_PX
      ) {
        return
      }
      if (!isFlatMapMode(map.getZoom())) {
        setPlacing(false)
        return
      }
      const { latitude, longitude } = normalizePosition(event.lngLat.lng, event.lngLat.lat)
      setPlacing(false)
      setDraft({ latitude, longitude })
    }
    const canvas = map.getCanvas?.()
    const previousCursor = canvas?.style.cursor ?? ''
    if (canvas) canvas.style.cursor = 'crosshair'
    map.on('click', onClick)
    return () => {
      map.off('click', onClick)
      if (canvas) canvas.style.cursor = previousCursor
    }
  }, [map, activePlacing])

  // Escape cancels placement mode or closes the context menu.
  useEffect(() => {
    if (!activePlacing && !activeMenu) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      setPlacing(false)
      setMenu(null)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [activePlacing, activeMenu])

  const startPlacing = useCallback(() => {
    if (!flat) return
    draggedRef.current = false
    setMenu(null)
    setPlacing(true)
  }, [flat])
  const cancelPlacing = useCallback(() => setPlacing(false), [])
  const closeMenu = useCallback(() => setMenu(null), [])
  const openFormAtMenu = useCallback(() => {
    if (menu && flat) setDraft({ latitude: menu.latitude, longitude: menu.longitude })
    setMenu(null)
  }, [menu, flat])
  const closeDraft = useCallback(() => setDraft(null), [])

  return {
    placing: activePlacing,
    menu,
    draft,
    startPlacing,
    cancelPlacing,
    closeMenu,
    openFormAtMenu,
    closeDraft,
  }
}
