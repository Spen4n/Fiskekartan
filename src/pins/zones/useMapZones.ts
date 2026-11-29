import { useEffect, useMemo, useState } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { isFlatMapMode } from '../layer/flatMapMode'
import { longitudeNear, viewportCells, type MapCell } from './mapGrid'
import type { MapZone, MapZonesBackend } from './mapZonesApi'

export interface ZoneFrame { cells: MapCell[]; zones: MapZone[] }
export const SETTLE_MS = 160
const REFRESH_MS = 60_000

/** A new viewer, filter or local write immediately invalidates the old frame.
 * Viewport reads are abortable, and a late response cannot restore an earlier map. */
export function useMapZones(map: MapLibreMap | null, active: boolean, backend: MapZonesBackend | null,
  filter: number, revision: number) {
  const [attempt, setAttempt] = useState(0)
  const scope = useMemo(() => ({map, active, backend, filter, revision, attempt}),
    [map, active, backend, filter, revision, attempt])
  const [result, setResult] = useState<{ scope: typeof scope; frame: ZoneFrame | null } | null>(null)
  useEffect(() => {
    const { map, active, backend, filter } = scope
    if (!map || !active || !backend || !filter) return
    let request: AbortController | undefined
    let timer: ReturnType<typeof setTimeout>
    let lastKey = ''
    let lastCells: MapCell[] = []
    let moving = false
    const load = (force = false) => {
      if (moving || !isFlatMapMode(map.getZoom()) || document.hidden) return
      const corners = viewportCells(map)
      if (!corners.length) return
      const key = JSON.stringify(corners)
      if (key === lastKey && !force) return
      if (lastKey !== key) lastCells = corners
      lastKey = key
      const cells = lastCells
      request?.abort()
      const current = new AbortController()
      request = current
      backend.list(cells, filter, current.signal).then(zones => {
        if (current.signal.aborted) return
        const centre = map.getCenter().lng
        const inView = zones.map(z => ({
          ...z, spot: { ...z.spot, longitude: longitudeNear(z.spot.longitude, centre) },
        }))
        setResult({ scope, frame: { cells, zones: inView } })
      }, () => {
        if (current.signal.aborted) return
        lastKey = ''
        setResult({ scope, frame: null })
      })
    }
    const start = () => {
      moving = true
      clearTimeout(timer)
      lastKey = ''
      request?.abort()
      setResult(null)
    }
    const settle = () => {
      moving = false
      clearTimeout(timer)
      timer = setTimeout(() => load(), SETTLE_MS)
    }
    const refresh = () => load(true)
    map.on('movestart', start)
    map.on('moveend', settle)
    map.on('zoomend', settle)
    map.on('resize', settle)
    document.addEventListener('visibilitychange', refresh)
    const interval = setInterval(refresh, REFRESH_MS)
    load()
    return () => {
      request?.abort()
      clearTimeout(timer)
      clearInterval(interval)
      map.off('movestart', start)
      map.off('moveend', settle)
      map.off('zoomend', settle)
      map.off('resize', settle)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [scope])
  const current = result?.scope === scope ? result : null
  return { frame: current?.frame ?? null, failed: !!current && !current.frame, retry: () => setAttempt(n => n + 1) }
}
