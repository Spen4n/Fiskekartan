// Shared Pin_Renderer, approach B (owner decision after spike S1): a separate transparent Three.js
// canvas above the MapLibre canvas. Pins are placed with map.project() in the map's 'render' event,
// which fires in the frame in which MapLibre draws. There is no continuous loop: drawing happens on
// map 'render', on 'resize', and once per requestAnimationFrame after setPins/invalidate.
import * as THREE from 'three'
import type { Map as MapLibreMap } from 'maplibre-gl'
import type { PinDesign } from '../../pin-design/types'
import { isFlatMapMode } from '../layer/flatMapMode'
import { addLights, buildPin } from './pinModel'
import { selectVisiblePins, type ProjectedPin } from './selectVisiblePins'

/** Screen pixels per pin unit (a 3-shape pin is about 40 px tall). */
export const PIN_PX = 16
/** Radians: the top of the pin leans away so the viewer sees it. */
export const VIEW_TILT = -0.45
/** Extra pixels around a pin's bounding box that still count as a hit (finger taps). */
export const HIT_TOLERANCE_PX = 8
/** The overlay canvas sits above the map canvas and below every app overlay (z-index 2 and up). */
export const CANVAS_Z_INDEX = '1'

export interface RenderPin {
  id: string
  lng: number
  lat: number
  /** Validated Pin_Design, schemaVersion 1. */
  design: PinDesign
  /** Padlock. */
  isPrivate: boolean
  /** Flame level source. Not drawn yet (flames stay open in task 19.4). */
  popularity: number
}

export interface PinRendererHost {
  attach(map: MapLibreMap): void
  detach(): void
}

/** Handle returned by renderPreview (the design calls it Disposable). */
export interface PreviewHandle {
  dispose(): void
}

export interface PinHit {
  id: string
  /** Screen position of the pin's anchor (its base point), CSS px in the map container. */
  x: number
  y: number
  /** Pixels the pin extends above its anchor. */
  height: number
}

export interface PinRenderer extends PinRendererHost {
  /** At most 20 are drawn; the rest are kept and selected per view (see selectVisiblePins). */
  setPins(pins: RenderPin[]): void
  /** false: draw nothing and release per-frame work. */
  setEnabled(enabled: boolean): void
  /** Request one redraw. */
  invalidate(): void
  /** Not implemented in H3: part of the Pin Creator (task 19.4 remainder). Throws. */
  renderPreview(canvas: HTMLCanvasElement, design: PinDesign): PreviewHandle
  /** The pin under a screen point (CSS px in the map container), or null. */
  pickPin(point: { x: number; y: number }): PinHit | null
  dispose(): void
}

interface Entry {
  key: string
  wrapper: THREE.Group
  /** Bounding box around the anchor in screen pixels, y pointing up. */
  box: { minX: number; maxX: number; minY: number; maxY: number }
}

interface Placed {
  id: string
  x: number
  y: number
  box: Entry['box']
}

function designKey(pin: RenderPin): string {
  return `${pin.isPrivate ? 1 : 0}|${JSON.stringify(pin.design)}`
}

export class ThreePinRenderer implements PinRenderer {
  private map: MapLibreMap | null = null
  private canvas: HTMLCanvasElement | null = null
  private renderer: THREE.WebGLRenderer | null = null
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.OrthographicCamera(0, 1, 0, -1, -1000, 1000)
  private readonly entries = new Map<string, Entry>()
  private pins: RenderPin[] = []
  private placed: Placed[] = []
  private enabled = false
  private raf = 0
  private width = 0
  private height = 0
  private dpr = 0

  constructor() {
    addLights(this.scene)
  }

  attach(map: MapLibreMap): void {
    if (this.map) this.detach()
    const canvas = document.createElement('canvas')
    canvas.className = 'pin-renderer-canvas'
    Object.assign(canvas.style, {
      position: 'absolute',
      inset: '0',
      width: '100%',
      height: '100%',
      pointerEvents: 'none',
      zIndex: CANVAS_Z_INDEX,
      display: 'none',
    })
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true })
    } catch (error) {
      canvas.remove()
      throw error
    }
    renderer.setClearColor(0x000000, 0)
    map.getContainer().appendChild(canvas)
    this.map = map
    this.canvas = canvas
    this.renderer = renderer
    map.on('render', this.onRender)
    map.on('resize', this.onResize)
    canvas.addEventListener('webglcontextrestored', this.onContextRestored)
    this.resize()
  }

  detach(): void {
    if (this.raf) cancelAnimationFrame(this.raf)
    this.raf = 0
    if (this.map) {
      this.map.off('render', this.onRender)
      this.map.off('resize', this.onResize)
    }
    this.canvas?.removeEventListener('webglcontextrestored', this.onContextRestored)
    for (const id of [...this.entries.keys()]) this.removeEntry(id)
    // Geometries and materials are shared module-wide and are never disposed here.
    this.renderer?.dispose()
    this.renderer?.forceContextLoss?.()
    this.canvas?.remove()
    this.map = null
    this.canvas = null
    this.renderer = null
    this.placed = []
    this.width = 0
    this.height = 0
    this.dpr = 0
  }

  dispose(): void {
    this.detach()
    this.pins = []
    this.enabled = false
  }

  setPins(pins: RenderPin[]): void {
    this.pins = [...pins]
    const ids = new Set(pins.map((p) => p.id))
    for (const id of [...this.entries.keys()]) if (!ids.has(id)) this.removeEntry(id)
    this.invalidate()
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled
    if (enabled) this.draw()
    else this.hide()
  }

  invalidate(): void {
    if (!this.enabled || !this.map || this.raf) return
    this.raf = requestAnimationFrame(() => {
      this.raf = 0
      this.draw()
    })
  }

  renderPreview(): PreviewHandle {
    throw new Error('PinRenderer.renderPreview is not implemented yet (Pin Creator, task 19.4 remainder)')
  }

  pickPin(point: { x: number; y: number }): PinHit | null {
    let best: Placed | null = null
    let bestDist = Infinity
    for (const p of this.placed) {
      const dx = point.x - p.x
      const dyUp = p.y - point.y
      const t = HIT_TOLERANCE_PX
      if (dx < p.box.minX - t || dx > p.box.maxX + t || dyUp < p.box.minY - t || dyUp > p.box.maxY + t) continue
      const dist = Math.hypot(dx - (p.box.minX + p.box.maxX) / 2, dyUp - (p.box.minY + p.box.maxY) / 2)
      // Topmost: the pin lowest on the screen is nearest to the viewer; then the closest centre; then id.
      const better =
        !best ||
        p.y > best.y ||
        (p.y === best.y && (dist < bestDist || (dist === bestDist && p.id < best.id)))
      if (better) {
        best = p
        bestDist = dist
      }
    }
    return best ? { id: best.id, x: best.x, y: best.y, height: best.box.maxY } : null
  }

  /** Ids of the pins drawn in the last frame (for tests and diagnostics). */
  getVisiblePinIds(): string[] {
    return this.placed.map((p) => p.id)
  }

  private readonly onRender = (): void => {
    if (this.raf) {
      cancelAnimationFrame(this.raf)
      this.raf = 0
    }
    this.draw()
  }

  private readonly onResize = (): void => {
    this.resize()
    this.draw()
  }

  private readonly onContextRestored = (): void => {
    this.dpr = 0
    this.resize()
    this.invalidate()
  }

  private resize(): void {
    const { map, renderer } = this
    if (!map || !renderer) return
    const container = map.getContainer()
    const w = container.clientWidth
    const h = container.clientHeight
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    if (w === this.width && h === this.height && dpr === this.dpr) return
    this.width = w
    this.height = h
    this.dpr = dpr
    renderer.setPixelRatio(dpr)
    renderer.setSize(w, h, false)
    this.camera.left = 0
    this.camera.right = w
    this.camera.top = 0
    this.camera.bottom = -h
    this.camera.updateProjectionMatrix()
  }

  private hide(): void {
    if (this.raf) cancelAnimationFrame(this.raf)
    this.raf = 0
    this.placed = []
    this.renderer?.clear()
    if (this.canvas) this.canvas.style.display = 'none'
  }

  private draw(): void {
    const { map, renderer, canvas } = this
    if (!this.enabled || !map || !renderer || !canvas) return
    // Checked on every draw so no stale frame survives a zoom change, independent of React.
    if (!isFlatMapMode(map.getZoom())) {
      this.hide()
      return
    }
    this.resize()
    if (this.width === 0 || this.height === 0) return
    canvas.style.display = ''

    const projected: ProjectedPin[] = this.pins.map((p) => {
      const pt = map.project([p.lng, p.lat])
      return { id: p.id, x: pt.x, y: pt.y }
    })
    const selected = selectVisiblePins(projected, this.width, this.height)
    const byId = new Map(this.pins.map((p) => [p.id, p]))

    for (const entry of this.entries.values()) entry.wrapper.visible = false
    const placed: Placed[] = []
    for (const s of selected) {
      const entry = this.ensureEntry(byId.get(s.id)!)
      entry.wrapper.position.set(s.x, -s.y, 0)
      entry.wrapper.visible = true
      placed.push({ id: s.id, x: s.x, y: s.y, box: entry.box })
    }
    this.placed = placed
    renderer.render(this.scene, this.camera)
  }

  private ensureEntry(pin: RenderPin): Entry {
    const key = designKey(pin)
    const existing = this.entries.get(pin.id)
    if (existing && existing.key === key) return existing
    if (existing) this.removeEntry(pin.id)
    const wrapper = new THREE.Group()
    wrapper.scale.setScalar(PIN_PX)
    const tilt = new THREE.Group()
    tilt.rotation.x = VIEW_TILT
    tilt.add(buildPin(pin.design, { padlock: pin.isPrivate }))
    wrapper.add(tilt)
    wrapper.updateMatrixWorld(true)
    const b = new THREE.Box3().setFromObject(wrapper)
    const entry: Entry = { key, wrapper, box: { minX: b.min.x, maxX: b.max.x, minY: b.min.y, maxY: b.max.y } }
    this.scene.add(wrapper)
    this.entries.set(pin.id, entry)
    return entry
  }

  private removeEntry(id: string): void {
    const entry = this.entries.get(id)
    if (!entry) return
    this.scene.remove(entry.wrapper)
    this.entries.delete(id)
  }
}

export function createPinRenderer(): PinRenderer {
  return new ThreePinRenderer()
}
