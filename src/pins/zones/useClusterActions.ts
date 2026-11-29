import { useCallback, useEffect, useRef, useState } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { MAP_MAX_ZOOM } from '../../config/mapConstants'
import { longitudeNear } from './mapGrid'
import type { MapZone } from './mapZonesApi'
import type { ZoneFrame } from './useMapZones'

export const DOUBLE_TAP_MS = 350

export function useClusterActions(map: MapLibreMap | null, frame: ZoneFrame | null, enabled: boolean) {
  const cells = frame?.cells
  const [opened, setOpened] = useState<{ cells: ZoneFrame['cells']; zone: number } | null>(null)
  const pending = useRef<{ id: string; timer: ReturnType<typeof setTimeout> } | null>(null)
  const double = useRef<{ id: string; time: number } | null>(null)
  const cancel = useCallback(() => {
    if (pending.current) clearTimeout(pending.current.timer)
    pending.current = null
  }, [])
  useEffect(() => { return cancel }, [cells, enabled, cancel])
  const close = useCallback(() => { cancel(); setOpened(null) }, [cancel])
  const zoom = useCallback((z: MapZone) => {
    cancel()
    if (!enabled || !map || !cells) return
    const time = performance.now()
    if (double.current?.id === z.spot.id && time - double.current.time < DOUBLE_TAP_MS) return
    double.current = { id: z.spot.id, time }
    if (map.getZoom() >= MAP_MAX_ZOOM) {
      setOpened({ cells, zone: z.zone })
      return
    }
    setOpened(null)
    map.easeTo({ center: [longitudeNear(z.spot.longitude, map.getCenter().lng), z.spot.latitude],
      zoom: Math.min(MAP_MAX_ZOOM, map.getZoom() + 2) })
  }, [map, cells, enabled, cancel])
  const press = useCallback((z: MapZone, keyboard = false) => {
    if (!cells || !enabled) return
    if (pending.current?.id === z.spot.id && !keyboard) { zoom(z); return }
    cancel()
    const open = () => { pending.current = null; setOpened({ cells, zone: z.zone }) }
    if (keyboard) open()
    else pending.current = { id: z.spot.id, timer: setTimeout(open, DOUBLE_TAP_MS) }
  }, [cells, enabled, cancel, zoom])
  const visible = enabled && opened && opened.cells === cells && frame?.zones.some(z => z.zone === opened.zone && z.total > 1)
  return { area: visible ? opened.zone : null, close, press, zoom }
}
