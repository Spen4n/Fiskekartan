import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import type { Map as MapLibreMap, MapMouseEvent } from 'maplibre-gl'
import type { PinHit, PinRenderer } from '../renderer/PinRenderer'
import type { ZoneFrame } from '../zones/useMapZones'

const DWELL_MS = 250
/** A brief gap between the pin and the empty map keeps the card mounted, so a jittery cursor does not flicker. */
const LEAVE_MS = 120

/** The mesh and its count badge are two hit targets for the same marker. */
export function usePinHover(map: MapLibreMap | null, renderer: PinRenderer | null, frame: ZoneFrame | null,
  enabled: boolean, pointer: RefObject<string>) {
  const [shown, setShown] = useState<{ hit: PinHit; frame: ZoneFrame } | null>(null)
  const target = useRef<string | null>(null)
  const badge = useRef<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const shownRef = useRef<{ hit: PinHit; frame: ZoneFrame } | null>(null)
  const show = useCallback((value: { hit: PinHit; frame: ZoneFrame } | null) => {
    shownRef.current = value
    setShown(value)
  }, [])

  const clear = useCallback(() => {
    clearTimeout(timer.current)
    target.current = null
    badge.current = null
    show(null)
  }, [show])

  const rest = useCallback((hit: PinHit | null) => {
    if (target.current === (hit?.id ?? null)) return
    clearTimeout(timer.current)
    target.current = hit?.id ?? null
    if (!hit) {
      if (shownRef.current) timer.current = setTimeout(() => show(null), LEAVE_MS)
      return
    }
    // Back on the same pin during the grace period: keep the card as it is.
    if (shownRef.current?.hit.id === hit.id && shownRef.current.frame === frame) return
    show(null)
    if (frame && enabled) {
      timer.current = setTimeout(() => show({ hit, frame }), DWELL_MS)
    }
  }, [frame, enabled, show])

  const onBadgeHover = useCallback((hit: PinHit | null, nextMesh?: PinHit | null) => {
    badge.current = hit?.id ?? null
    rest(hit ?? nextMesh ?? null)
  }, [rest])

  useEffect(() => {
    if (!map || !renderer || !enabled || !frame) return
    const canvas = map.getCanvas()
    const pins = renderer
    let raf = 0
    let point: { x: number; y: number } | null = null
    function leave() {
      if (raf) cancelAnimationFrame(raf)
      raf = 0
      point = null
      canvas.style.cursor = ''
      clear()
    }
    function apply() {
      raf = 0
      if (!point || badge.current || pointer.current === 'touch') return
      const hit = pins.pickPin(point)
      canvas.style.cursor = hit ? 'pointer' : ''
      rest(hit)
    }
    const onMove = (event: MapMouseEvent) => {
      point = event.point
      if (!raf) raf = requestAnimationFrame(apply)
    }
    const onCanvasLeave = (event: MouseEvent) => {
      if (event.relatedTarget instanceof Element && event.relatedTarget.closest('.zone-badge')) return
      leave()
    }
    const onPointerMove = (event: PointerEvent) => { pointer.current = event.pointerType || 'mouse' }
    const onVisibility = () => { if (document.hidden) leave() }
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') leave() }
    const container = map.getContainer()
    container.addEventListener('pointermove', onPointerMove, true)
    container.addEventListener('pointerleave', leave)
    canvas.addEventListener('mouseleave', onCanvasLeave)
    document.addEventListener('visibilitychange', onVisibility)
    document.addEventListener('keydown', onKey)
    map.on('mousemove', onMove)
    map.on('movestart', leave)
    map.on('click', leave)
    return () => {
      container.removeEventListener('pointermove', onPointerMove, true)
      container.removeEventListener('pointerleave', leave)
      canvas.removeEventListener('mouseleave', onCanvasLeave)
      document.removeEventListener('visibilitychange', onVisibility)
      document.removeEventListener('keydown', onKey)
      map.off('mousemove', onMove)
      map.off('movestart', leave)
      map.off('click', leave)
      leave()
    }
  }, [map, renderer, frame, enabled, pointer, rest, clear])

  return { hit: enabled && shown?.frame === frame ? shown?.hit ?? null : null, clear, onBadgeHover }
}
