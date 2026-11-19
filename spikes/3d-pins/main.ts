// S1 harness: run with the dev server at /spikes/3d-pins/index.html?mode=A|B|none
import '../../src/map/maplibreSetup.ts'
import 'maplibre-gl/dist/maplibre-gl.css'
import { Map as MapLibreMap, type StyleSpecification } from 'maplibre-gl'
import { buildMapStyle } from '../../src/map/buildMapStyle.ts'
import { applyMapTheme } from '../../src/map/mapTheme.ts'
import { MAP_MAX_ZOOM, MAP_MIN_ZOOM, PROJECTION_TRANSITION_END } from '../../src/config/mapConstants.ts'
import { syntheticPins } from './data.ts'
import { createApproachA } from './approachA.ts'
import { createApproachB } from './approachB.ts'
import { materialCount } from './pinScene.ts'
import type { Approach } from './approach.ts'

const params = new URLSearchParams(location.search)
const mode = (params.get('mode') ?? 'A').toUpperCase()
const out = document.getElementById('out')!
const log = (s: string) => { out.textContent = s }

const res = await fetch('/map-styles/fiskekartan.json')
const atlas = new URL('relief/materials', res.url).href
const style = applyMapTheme(buildMapStyle((await res.json()) as StyleSpecification), 'archipelago', atlas)

const map = new MapLibreMap({ container: 'map', style, center: [18.4, 59.45], zoom: 8.5, maxPitch: 60 })
map.setMinZoom(MAP_MIN_ZOOM); map.setMaxZoom(MAP_MAX_ZOOM)
await new Promise((r) => map.once('load', r))

const pins = syntheticPins(20)
const approach: Approach | null = mode === 'A' ? createApproachA(map, pins) : mode === 'B' ? createApproachB(map, pins) : null

// Pins only in Flat_Map_Mode (zoom >= PROJECTION_TRANSITION_END), same event as the zoom change.
const visibility = { drawnBelowEnd: 0, notFlatWhileDrawn: 0, toggles: 0 }
const isFlat = () => map.getZoom() >= PROJECTION_TRANSITION_END
const sync = () => {
  if (!approach) return
  const want = isFlat()
  if (want !== approach.isEnabled()) { approach.setEnabled(want); visibility.toggles++ }
}
map.on('zoom', sync)
sync()
map.on('render', () => {
  if (!approach?.isEnabled()) return
  if (map.getZoom() < PROJECTION_TRANSITION_END) visibility.drawnBelowEnd++
  const t = (map.style as unknown as { projection?: { transitionState?: number } }).projection?.transitionState ?? 0
  if (t > 0) visibility.notFlatWhileDrawn++
})

// ---- measurement -------------------------------------------------------------
type Sample = { dt: number }
async function measure(name: string, run: () => Promise<void>) {
  const frames: Sample[] = []
  let last = performance.now(), on = true
  const startCalls = approach?.stats().frames ?? 0
  const tick = (t: number) => { frames.push({ dt: t - last }); last = t; if (on) requestAnimationFrame(tick) }
  requestAnimationFrame(tick)
  const mem0 = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0
  await run()
  on = false
  await new Promise((r) => setTimeout(r, 30))
  const d = frames.slice(2).map((f) => f.dt).sort((a, b) => a - b)
  const mean = d.reduce((a, b) => a + b, 0) / Math.max(d.length, 1)
  const mem1 = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0
  const s = approach?.stats()
  return {
    scenario: name, frames: d.length, meanMs: +mean.toFixed(2), fps: +(1000 / mean).toFixed(1),
    p95Ms: +(d[Math.floor(d.length * 0.95)] ?? 0).toFixed(2), maxMs: +(d[d.length - 1] ?? 0).toFixed(2),
    pinFrames: (s?.frames ?? 0) - startCalls, drawCalls: s?.drawCalls ?? 0, triangles: s?.triangles ?? 0,
    heapMB: +(mem1 / 1048576).toFixed(1), heapDeltaMB: +((mem1 - mem0) / 1048576).toFixed(2),
  }
}
const idle = () => new Promise<void>((r) => map.once('idle', () => r()))
const ease = (o: Parameters<MapLibreMap['easeTo']>[0]) => new Promise<void>((r) => { map.once('moveend', () => r()); map.easeTo(o) })
const reset = async () => { map.jumpTo({ center: [18.4, 59.45], zoom: 8.5, bearing: 0, pitch: 0 }); await idle() }

const scenarios: Record<string, () => Promise<void>> = {
  idle: async () => { await new Promise((r) => setTimeout(r, 3000)) },
  pan: async () => { for (const dx of [300, -600, 300]) await ease({ offset: [dx, 120], duration: 1500, easing: (n) => n }) },
  zoom: async () => { await ease({ zoom: 14, duration: 4000 }); await ease({ zoom: 7.2, duration: 4000 }) },
  fastReversals: async () => {
    for (let i = 0; i < 8; i++) { await ease({ zoom: 7.1, duration: 120 }); await ease({ zoom: 6.9, duration: 120 }) }
    for (let i = 0; i < 4; i++) { await ease({ zoom: 12, duration: 300 }); await ease({ zoom: 9, duration: 300 }) }
  },
  transition: async () => { await ease({ zoom: 4, duration: 2500 }); await ease({ zoom: 9, duration: 2500 }) },
  rotate: async () => { await ease({ bearing: 180, duration: 3000, easing: (n) => n }); await ease({ bearing: 359, duration: 3000, easing: (n) => n }) },
  tilt: async () => { await ease({ pitch: 60, duration: 3000 }); await ease({ pitch: 0, duration: 3000 }) },
}

async function placement() {
  if (!approach) return null
  const views = [[18.4, 59.45, 8.5, 0], [18.0, 59.3, 11, 0], [18.9, 59.7, 13, 0], [18.4, 59.45, 9.5, 45]]
  let max = 0, sum = 0, n = 0
  for (const [lng, lat, zoom, bearing] of views) {
    map.jumpTo({ center: [lng, lat], zoom, bearing, pitch: 0 }); await idle()
    for (const e of approach.placementErrors()) { max = Math.max(max, e); sum += e; n++ }
  }
  return { maxPx: +max.toFixed(3), meanPx: +(sum / Math.max(n, 1)).toFixed(3) }
}

async function runAll() {
  const results: unknown[] = []
  for (const [name, fn] of Object.entries(scenarios)) {
    await reset()
    results.push(await measure(name, fn))
    log(JSON.stringify(results, null, 1))
  }
  await reset()
  const summary = {
    mode: approach?.name ?? 'none (map only)', ua: navigator.userAgent, dpr: devicePixelRatio,
    viewport: [innerWidth, innerHeight], materials: materialCount(), placement: await placement(), visibility, results,
  }
  ;(window as unknown as { __s1: unknown }).__s1 = summary
  log(JSON.stringify(summary, null, 1))
  return summary
}
;(window as unknown as { __s1run: () => Promise<unknown>; __map: MapLibreMap }).__s1run = runAll
;(window as unknown as { __map: MapLibreMap; __approach: unknown }).__map = map
;(window as unknown as { __approach: unknown }).__approach = approach
document.getElementById('run')!.addEventListener('click', () => void runAll())
document.getElementById('mode')!.textContent = approach?.name ?? 'none (map only)'
if (params.get('auto') === '1') void runAll()