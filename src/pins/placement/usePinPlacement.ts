import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Map as MapLibreMap, MapMouseEvent } from 'maplibre-gl'
import { SPOT_ZOOM } from '../../map/MapNavigationContext'
import { normalizePosition } from '../forms/validation'
import { isFlatMapMode } from '../layer/flatMapMode'
import { requestDeviceLocation, type LocationError } from './deviceLocation'

/** A pointer that moved further than this between press and click was a drag, not a tap. */
const CLICK_SLOP_PX = 5
// The browser's acquisition timeout excludes time spent waiting for permission.
const REQUEST_DEADLINE_MS = 30_000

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
  /** Metres reported by the device, null if unknown, omitted for a manual choice. */
  accuracy?: number | null
}

type Flow = { step: 'idle' | 'pick' } | { step: 'review' | 'form'; position: Draft }
type LocationStatus = 'idle' | 'pending' | LocationError

/** A map click opens the form directly. A device reading first opens a draggable preview. */
export function usePinPlacement(map: MapLibreMap | null, flat: boolean) {
  const [flow, setFlow] = useState<Flow>({ step: 'idle' })
  const [menu, setMenu] = useState<ContextMenuState | null>(null)
  const [locationStatus, setLocationStatus] = useState<LocationStatus>('idle')
  const pending = useRef<{ timer: number } | null>(null)
  const draggedRef = useRef(false)
  const downRef = useRef<{ x: number; y: number } | null>(null)
  const pointerTypeRef = useRef('mouse')
  const picking = flow.step === 'pick' || flow.step === 'review'
  const placing = picking && flat
  const draft = 'position' in flow ? flow.position : null
  const hasDraft = draft !== null

  // getCurrentPosition has no abort handle. Disown the request synchronously so
  // even a late result from a previous placement cannot move the camera or draft.
  const cancelRequest = useCallback(() => {
    if (pending.current) window.clearTimeout(pending.current.timer)
    pending.current = null
  }, [])
  useLayoutEffect(() => cancelRequest, [map, flat, cancelRequest])

  const cancelPlacing = useCallback(() => {
    cancelRequest()
    setLocationStatus('idle')
    setFlow({ step: 'idle' })
  }, [cancelRequest])

  if (!flat && picking) {
    // An empty placement ends at the globe. Keep an existing draft and its form fields.
    setFlow(flow.step === 'review' ? { step: 'form', position: flow.position } : { step: 'idle' })
    if (locationStatus !== 'denied') setLocationStatus('idle')
  }

  const stopLocating = useCallback(() => {
    cancelRequest()
    setLocationStatus(status => status === 'denied' ? status : 'idle')
  }, [cancelRequest])

  const chooseOnMap = useCallback((position: Draft) => {
    stopLocating()
    setFlow(current => {
      if (current.step === 'review') return { step: 'review', position }
      if (current.step === 'pick') return { step: 'form', position }
      return current
    })
  }, [stopLocating])

  const beginMarkerDrag = useCallback(() => {
    draggedRef.current = true
    stopLocating()
  }, [stopLocating])

  function locate() {
    if (!map || !placing || pending.current || locationStatus === 'denied') return
    const request = { timer: window.setTimeout(() => {
      if (pending.current !== request) return
      cancelRequest()
      setLocationStatus('timeout')
    }, REQUEST_DEADLINE_MS) }
    pending.current = request
    setLocationStatus('pending')
    requestDeviceLocation(result => {
      if (pending.current !== request) return
      cancelRequest()
      if (!isFlatMapMode(map.getZoom())) return
      if ('error' in result) {
        setLocationStatus(result.error)
        return
      }
      const position = result.position
      setLocationStatus('idle')
      setFlow({ step: 'review', position })
      // A long animated flight can pass through globe mode, which cancels placement.
      map.jumpTo({ center: [position.longitude, position.latitude], zoom: Math.max(map.getZoom(), SPOT_ZOOM) })
    })
  }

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
      // A touch long-press can also raise `contextmenu`; it does not start placement.
      if (pointerTypeRef.current === 'touch' || hasDraft) return
      const original = event.originalEvent as MouseEvent | undefined
      original?.preventDefault?.()
      const position = normalizePosition(event.lngLat.lng, event.lngLat.lat)
      cancelPlacing()
      setMenu({
        x: original?.clientX ?? event.point?.x ?? 0,
        y: original?.clientY ?? event.point?.y ?? 0,
        ...position,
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
  }, [map, hasDraft, cancelPlacing])

  useEffect(() => {
    if (!map || !placing) return
    const onClick = (event: MapMouseEvent) => {
      if (draggedRef.current) return
      const original = event.originalEvent as MouseEvent | undefined
      if (original?.target instanceof Element && original.target.closest('.pin-draft-marker')) return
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
        cancelPlacing()
        return
      }
      chooseOnMap(normalizePosition(event.lngLat.lng, event.lngLat.lat))
    }
    const canvas = map.getCanvas?.()
    const previousCursor = canvas?.style.cursor ?? ''
    if (canvas) canvas.style.cursor = 'crosshair'
    map.on('click', onClick)
    return () => {
      map.off('click', onClick)
      if (canvas) canvas.style.cursor = previousCursor
    }
  }, [map, placing, chooseOnMap, cancelPlacing])

  useEffect(() => {
    if (!placing && !menu) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      cancelPlacing()
      setMenu(null)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [placing, menu, cancelPlacing])

  function startPlacing() {
    if (!flat || flow.step !== 'idle') return
    draggedRef.current = false
    setMenu(null)
    setLocationStatus('idle')
    setFlow({ step: 'pick' })
  }
  function openFormAtMenu() {
    if (menu && flat) setFlow({ step: 'form', position: { latitude: menu.latitude, longitude: menu.longitude } })
    setMenu(null)
  }
  function adjustPosition() {
    if (flat && flow.step === 'form') setFlow({ step: 'review', position: flow.position })
  }
  function confirmPosition() {
    if (flow.step !== 'review') return
    stopLocating()
    setFlow({ step: 'form', position: flow.position })
  }
  const closeMenu = useCallback(() => setMenu(null), [])
  return {
    placing, reviewing: flow.step === 'review', menu, draft, locationStatus, locate,
    startPlacing, cancelPlacing, closeMenu, openFormAtMenu, closeDraft: cancelPlacing, adjustPosition, confirmPosition,
    chooseOnMap, beginMarkerDrag,
  }
}

export type PinPlacement = ReturnType<typeof usePinPlacement>
