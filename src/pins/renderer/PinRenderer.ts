// Shared Pin_Renderer, approach B (owner decision after spike S1): a separate transparent Three.js
// canvas above the MapLibre canvas. Pins are placed with map.project() in the map's 'render' event,
// which fires in the frame in which MapLibre draws. Drawing happens on map 'render', on 'resize', and
// once per requestAnimationFrame after setPins/invalidate. While pins are visible a slow overlay-only
// spin loop (about 12 fps, never map.triggerRepaint) also runs; see spinAllowed for when it stops.
// Private pins get a screen-oriented 2D padlock sprite that is not part of the spinning model.
import * as THREE from 'three'
import type { Map as MapLibreMap } from 'maplibre-gl'
import type { PinDesign } from '../../pin-design/types'
import { isFlatMapMode } from '../layer/flatMapMode'
import { addLights, buildPin } from './pinModel'
import { flameLevel } from './flameLevel'
import { PIN_SPIN_DEG_PER_S, PIN_SPIN_FPS, PIN_TILT_DEG } from './pinMotion'
import { PinPreview, type PreviewHandle, type PreviewOptions } from './PinPreview'
import { selectVisiblePins, type ProjectedPin } from './selectVisiblePins'

/** Screen pixels per pin unit (a 3-shape pin is about 40 px tall). */
export const PIN_PX = 16
/** Size of the 2D padlock icon of private pins, CSS px. */
export const PADLOCK_PX = 15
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
  /** Draws the 2D padlock icon (visibility 'private', also for favourite copies). */
  isPrivate: boolean
  /** Flame level source. Not drawn yet (flames stay open in task 19.4). */
  popularity: number
}

export interface PinRendererHost {
  attach(map: MapLibreMap): void
  detach(): void
}

export type { PreviewHandle, PreviewOptions }

export interface PinHit {
  id: string
  /** Screen position of the pin's anchor (its base point), CSS px in the map container. */
  x: number
  y: number
  /** Pixels the pin extends above its anchor. */
  height: number
  /** Existing screen-space extents used to place a preview clear of the model. */
  halfWidth?: number
  below?: number
}

export interface PinRenderer extends PinRendererHost {
  /** Receives one representative per occupied zone, at most 20. */
  setPins(pins: RenderPin[]): void
  /** false: draw nothing and release per-frame work. */
  setEnabled(enabled: boolean): void
  /** Request one redraw. */
  invalidate(): void
  /**
   * Rotatable preview of one design in the given canvas (Pin Creator). Uses the same pin model,
   * lights and shared caches as the map pins. Throws when WebGL is unavailable.
   */
  renderPreview(canvas: HTMLCanvasElement, design: PinDesign, options?: PreviewOptions): PreviewHandle
  /** The pin under a screen point (CSS px in the map container), or null. */
  pickPin(point: { x: number; y: number }): PinHit | null
  dispose(): void
}

interface Entry {
  key: string
  wrapper: THREE.Group
  /** Inner group spun around the pin's own vertical axis. */
  spin: THREE.Group
  /** Screen-oriented padlock, a child of the scene (not of the spin group). Private pins only. */
  lock: THREE.Sprite | null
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

  private spinRaf = 0
  private lastFrame = 0
  private lockMaterial: THREE.SpriteMaterial | null = null

  constructor() {
    addLights(this.scene, 'map')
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
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.setClearColor(0x000000, 0)
    map.getContainer().appendChild(canvas)
    this.map = map
    this.canvas = canvas
    this.renderer = renderer
    map.on('render', this.onRender)
    map.on('resize', this.onResize)
    canvas.addEventListener('webglcontextrestored', this.onContextRestored)
    document.addEventListener('visibilitychange', this.onVisibility)
    this.resize()
  }

  detach(): void {
    if (this.raf) cancelAnimationFrame(this.raf)
    this.raf = 0
    this.stopSpin()
    document.removeEventListener('visibilitychange', this.onVisibility)
    if (this.map) {
      this.map.off('render', this.onRender)
      this.map.off('resize', this.onResize)
    }
    this.canvas?.removeEventListener('webglcontextrestored', this.onContextRestored)
    for (const id of [...this.entries.keys()]) this.removeEntry(id)
    // Shape geometries and materials are shared module-wide and are never disposed here.
    // The padlock texture and sprite material belong to this renderer.
    this.lockMaterial?.map?.dispose()
    this.lockMaterial?.dispose()
    this.lockMaterial = null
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

  renderPreview(canvas: HTMLCanvasElement, design: PinDesign, options?: PreviewOptions): PreviewHandle {
    return new PinPreview(canvas, design, options)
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
    return best ? {
      id: best.id, x: best.x, y: best.y, height: best.box.maxY,
      halfWidth: Math.max(-best.box.minX, best.box.maxX), below: Math.max(0, -best.box.minY),
    } : null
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
    this.stopSpin()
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

    for (const entry of this.entries.values()) {
      entry.wrapper.visible = false
      if (entry.lock) entry.lock.visible = false
    }
    const placed: Placed[] = []
    for (const s of selected) {
      const pin = byId.get(s.id)!
      const entry = this.ensureEntry(pin)
      entry.wrapper.userData.flameLevel = flameLevel(pin.popularity)
      entry.wrapper.position.set(s.x, -s.y, 0)
      entry.wrapper.visible = true
      if (entry.lock) {
        // Upper-right corner of the pin's screen box; fixed on screen, so it never spins.
        entry.lock.position.set(s.x + entry.box.maxX, -s.y + entry.box.maxY, 1)
        entry.lock.visible = true
      }
      entry.spin.rotation.y = this.spinAngle()
      placed.push({ id: s.id, x: s.x, y: s.y, box: entry.box })
    }
    this.placed = placed
    renderer.render(this.scene, this.camera)
    this.lastFrame = performance.now()
    this.syncSpin()
  }

  // ---- Overlay-only spin loop. Never touches the map (no triggerRepaint). ----

  private reducedMotion(): boolean {
    return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  }

  private spinAngle(): number {
    if (this.reducedMotion()) return 0
    return THREE.MathUtils.degToRad(PIN_SPIN_DEG_PER_S) * (performance.now() / 1000)
  }

  private spinAllowed(): boolean {
    if (!this.enabled || !this.map || this.placed.length === 0) return false
    if (document.visibilityState !== 'visible') return false
    return !this.reducedMotion()
  }

  private getLockMaterial(): THREE.SpriteMaterial {
    if (!this.lockMaterial) {
      const texture = new THREE.CanvasTexture(drawPadlockCanvas())
      texture.colorSpace = THREE.SRGBColorSpace
      this.lockMaterial = new THREE.SpriteMaterial({ map: texture, depthTest: false, depthWrite: false, transparent: true })
    }
    return this.lockMaterial
  }

  private syncSpin(): void {
    if (!this.spinAllowed()) this.stopSpin()
    else if (!this.spinRaf) this.spinRaf = requestAnimationFrame(this.spinTick)
  }

  private stopSpin(): void {
    if (this.spinRaf) cancelAnimationFrame(this.spinRaf)
    this.spinRaf = 0
  }

  private readonly spinTick = (): void => {
    this.spinRaf = 0
    if (!this.spinAllowed() || !this.renderer) return
    // Skip frames below the target rate, and right after a map-driven draw.
    if (performance.now() - this.lastFrame >= 1000 / PIN_SPIN_FPS) {
      const angle = this.spinAngle()
      for (const entry of this.entries.values()) if (entry.wrapper.visible) entry.spin.rotation.y = angle
      this.renderer.render(this.scene, this.camera)
      this.lastFrame = performance.now()
    }
    this.spinRaf = requestAnimationFrame(this.spinTick)
  }

  private readonly onVisibility = (): void => {
    this.syncSpin()
  }

  private ensureEntry(pin: RenderPin): Entry {
    const key = designKey(pin)
    const existing = this.entries.get(pin.id)
    if (existing && existing.key === key) return existing
    if (existing) this.removeEntry(pin.id)
    const wrapper = new THREE.Group()
    wrapper.scale.setScalar(PIN_PX)
    const tilt = new THREE.Group()
    tilt.rotation.x = THREE.MathUtils.degToRad(PIN_TILT_DEG)
    const spin = new THREE.Group()
    spin.add(buildPin(pin.design))
    tilt.add(spin)
    wrapper.add(tilt)
    // Box from the tilted model only (the padlock is not part of it): the union of two spin angles
    // so the hit area covers the rotation.
    const b = new THREE.Box3()
    for (const a of [0, Math.PI / 2]) {
      spin.rotation.y = a
      wrapper.updateMatrixWorld(true)
      b.union(new THREE.Box3().setFromObject(wrapper))
    }
    spin.rotation.y = 0
    wrapper.updateMatrixWorld(true)
    let lock: THREE.Sprite | null = null
    if (pin.isPrivate) {
      lock = new THREE.Sprite(this.getLockMaterial())
      lock.name = 'padlock'
      lock.scale.set(PADLOCK_PX, PADLOCK_PX, 1)
      lock.renderOrder = 10
      lock.visible = false
      this.scene.add(lock)
    }
    const entry: Entry = { key, wrapper, spin, lock, box: { minX: b.min.x, maxX: b.max.x, minY: b.min.y, maxY: b.max.y } }
    this.scene.add(wrapper)
    this.entries.set(pin.id, entry)
    return entry
  }

  private removeEntry(id: string): void {
    const entry = this.entries.get(id)
    if (!entry) return
    this.scene.remove(entry.wrapper)
    if (entry.lock) this.scene.remove(entry.lock)
    this.entries.delete(id)
  }
}

/** Draws the padlock icon once: ivory shackle, bronze body, dark outline for contrast on water and land. */
function drawPadlockCanvas(): HTMLCanvasElement {
  const size = 64
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas
  const outline = '#0b1a22'
  ctx.lineCap = 'round'
  // Shackle: dark wide stroke first, then the ivory stroke on top.
  const shackle = () => {
    ctx.beginPath()
    ctx.moveTo(20, 30)
    ctx.lineTo(20, 22)
    ctx.arc(32, 22, 12, Math.PI, 0)
    ctx.lineTo(44, 30)
  }
  shackle()
  ctx.strokeStyle = outline
  ctx.lineWidth = 12
  ctx.stroke()
  shackle()
  ctx.strokeStyle = '#f3ead7'
  ctx.lineWidth = 6
  ctx.stroke()
  // Body.
  ctx.beginPath()
  ctx.roundRect(11, 29, 42, 31, 6)
  ctx.fillStyle = '#b08d57'
  ctx.fill()
  ctx.lineWidth = 5
  ctx.strokeStyle = outline
  ctx.stroke()
  // Keyhole.
  ctx.fillStyle = outline
  ctx.beginPath()
  ctx.arc(32, 41, 4, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillRect(30, 41, 4, 10)
  return canvas
}

export { createPinSnapshotRenderer, type PinSnapshotRenderer } from './PinSnapshot'

export function createPinRenderer(): PinRenderer {
  return new ThreePinRenderer()
}
