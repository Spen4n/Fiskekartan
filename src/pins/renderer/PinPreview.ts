// Pin Creator preview: one pin in its own small WebGL canvas, built with the same buildPin, lights,
// shared geometry cache and shared material cache as the map pins (Requirement 7.9).
// Nothing runs continuously unless the idle turntable is on: drawing happens on change, on drag,
// on resize and, with the turntable, once per animation frame.
import * as THREE from 'three'
import type { PinDesign } from '../../pin-design/types'
import { getShapeGeometry } from './geometryCache'
import { addLights, buildPin } from './pinModel'

export interface PreviewOptions {
  /** Slow idle turn around the Y axis. Off for users who prefer reduced motion. */
  turntable?: boolean
  /** Called with the layer index (bottom to top) when the user taps a shape. Never called after a drag. */
  onSelectLayer?: (index: number) => void
  /**
   * Finds the layer under a point in normalised device coordinates (-1..1, y up). Defaults to a
   * raycast against the layer meshes. Injectable so tests do not need real projection.
   */
  pickLayerAt?: (ndc: { x: number; y: number }) => number | null
}

/** A pointer that moves at most this many CSS px between down and up is a tap, not a drag. */
export const TAP_MAX_MOVE_PX = 6
/** A press longer than this (ms) is not a tap. */
export const TAP_MAX_DURATION_MS = 500

/**
 * Chooses the layer from raycast hits: the nearest hit that carries a layer index.
 * Raycaster results are already sorted by distance; this does not rely on that.
 */
export function pickNearestLayer(hits: ReadonlyArray<{ distance: number; object: { userData: Record<string, unknown> } }>): number | null {
  let best: { distance: number; index: number } | null = null
  for (const hit of hits) {
    const index = hit.object.userData.layerIndex
    if (typeof index !== 'number') continue
    if (!best || hit.distance < best.distance) best = { distance: hit.distance, index }
  }
  return best ? best.index : null
}

/** Handle returned by renderPreview (the design calls it Disposable). */
export interface PreviewHandle {
  /** Show another design; `selected` is the index of the shape to outline. */
  update(design: PinDesign, selected?: number | null): void
  setTurntable(enabled: boolean): void
  dispose(): void
}

const FOV = 35
const START_PITCH = 0.25
const MAX_PITCH = 0.7
const DRAG_RADIANS_PER_PX = 0.012
/** Radians per second of the idle turn. */
const TURNTABLE_SPEED = 0.5
const OUTLINE_COLOR = 0xffe2a2
const OUTLINE_SCALE = 1.08

export class PinPreview implements PreviewHandle {
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100)
  private readonly pivot = new THREE.Group()
  private readonly outlineMaterial = new THREE.MeshBasicMaterial({ color: OUTLINE_COLOR, side: THREE.BackSide })
  private observer: ResizeObserver | null = null
  private pin: THREE.Group | null = null
  private design: PinDesign
  private selected: number | null = null
  private radius = 1
  private yaw = 0.6
  private pitch = START_PITCH
  private width = 0
  private height = 0
  private dpr = 0
  private turntable: boolean
  private dragging = false
  private lastX = 0
  private lastY = 0
  private downX = 0
  private downY = 0
  private downTime = 0
  private pointerId: number | null = null
  /** True once the press moved beyond the tap threshold, or is not a single primary pointer. */
  private notATap = false
  private readonly onSelectLayer?: (index: number) => void
  private readonly pickOverride?: (ndc: { x: number; y: number }) => number | null
  private readonly raycaster = new THREE.Raycaster()
  private raf = 0
  private lastTick = 0
  private disposed = false

  private readonly canvas: HTMLCanvasElement

  constructor(canvas: HTMLCanvasElement, design: PinDesign, options: PreviewOptions = {}) {
    this.canvas = canvas
    this.design = design
    this.turntable = options.turntable ?? false
    this.onSelectLayer = options.onSelectLayer
    this.pickOverride = options.pickLayerAt
    // Throws when WebGL is unavailable; the caller shows a text fallback.
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true })
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.setClearColor(0x000000, 0)
    addLights(this.scene)
    this.scene.add(this.pivot)

    canvas.addEventListener('pointerdown', this.onPointerDown)
    canvas.addEventListener('pointermove', this.onPointerMove)
    canvas.addEventListener('pointerup', this.onPointerUp)
    canvas.addEventListener('pointercancel', this.onPointerCancel)
    canvas.addEventListener('webglcontextlost', this.onContextLost)
    canvas.addEventListener('webglcontextrestored', this.onContextRestored)
    if (typeof ResizeObserver !== 'undefined') {
      this.observer = new ResizeObserver(this.onResize)
      this.observer.observe(canvas)
    }
    this.rebuild()
    this.resize()
    this.draw()
    this.updateLoop()
  }

  update(design: PinDesign, selected: number | null = null): void {
    if (this.disposed) return
    this.design = design
    this.selected = selected
    this.rebuild()
    this.draw()
  }

  setTurntable(enabled: boolean): void {
    if (this.disposed || enabled === this.turntable) return
    this.turntable = enabled
    this.updateLoop()
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    if (this.raf) cancelAnimationFrame(this.raf)
    this.raf = 0
    const c = this.canvas
    c.removeEventListener('pointerdown', this.onPointerDown)
    c.removeEventListener('pointermove', this.onPointerMove)
    c.removeEventListener('pointerup', this.onPointerUp)
    c.removeEventListener('pointercancel', this.onPointerCancel)
    c.removeEventListener('webglcontextlost', this.onContextLost)
    c.removeEventListener('webglcontextrestored', this.onContextRestored)
    this.observer?.disconnect()
    this.observer = null
    this.pivot.clear()
    this.pin = null
    // Geometries and pin materials are shared module-wide and are never disposed here;
    // only the outline material belongs to this preview.
    this.outlineMaterial.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss?.()
  }

  /** Builds the pin group for the current design and frames it. */
  private rebuild(): void {
    if (this.pin) this.pivot.remove(this.pin)
    const pin = buildPin(this.design, { padlock: false })
    const top = (pin.userData.height as number) ?? 1
    pin.position.y = -top / 2
    // Tag the layer meshes (the first children, bottom to top) so a tap can be mapped back to a layer.
    // The outline and any padlock are added later or after these, and carry no tag.
    this.design.shapes.forEach((_, i) => {
      const layerMesh = pin.children[i]
      if (layerMesh) layerMesh.userData.layerIndex = i
    })
    if (this.selected !== null) {
      const mesh = pin.children[this.selected]
      if (mesh instanceof THREE.Mesh) {
        const outline = new THREE.Mesh(getShapeGeometry(this.design.shapes[this.selected].shape), this.outlineMaterial)
        outline.scale.setScalar(OUTLINE_SCALE)
        mesh.add(outline)
      }
    }
    this.pivot.add(pin)
    this.pin = pin
    // A sphere around the pin; 0.9 covers the widest shapes after any rotation.
    this.radius = Math.max(top / 2, 0.9) * 1.1
    this.frame()
  }

  private frame(): void {
    const aspect = this.width > 0 && this.height > 0 ? this.width / this.height : 1
    this.camera.aspect = aspect
    const vertical = (FOV * Math.PI) / 360
    const half = Math.min(vertical, Math.atan(Math.tan(vertical) * aspect))
    const distance = this.radius / Math.sin(half)
    this.camera.position.set(0, 0, distance)
    this.camera.near = Math.max(distance - this.radius * 2, 0.05)
    this.camera.far = distance + this.radius * 2
    this.camera.lookAt(0, 0, 0)
    this.camera.updateProjectionMatrix()
  }

  private resize(): void {
    const w = this.canvas.clientWidth
    const h = this.canvas.clientHeight
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    if (w === this.width && h === this.height && dpr === this.dpr) return
    this.width = w
    this.height = h
    this.dpr = dpr
    if (w === 0 || h === 0) return
    this.renderer.setPixelRatio(dpr)
    this.renderer.setSize(w, h, false)
    this.frame()
  }

  private draw(): void {
    if (this.disposed || this.width === 0 || this.height === 0) return
    this.pivot.rotation.set(this.pitch, this.yaw, 0)
    this.renderer.render(this.scene, this.camera)
  }

  private updateLoop(): void {
    if (this.disposed) return
    if (this.turntable && !this.dragging) {
      if (!this.raf) {
        this.lastTick = 0
        this.raf = requestAnimationFrame(this.tick)
      }
    } else if (this.raf) {
      cancelAnimationFrame(this.raf)
      this.raf = 0
    }
  }

  private readonly tick = (time: number): void => {
    this.raf = 0
    if (this.disposed || !this.turntable || this.dragging) return
    if (this.lastTick) this.yaw += ((time - this.lastTick) / 1000) * TURNTABLE_SPEED
    this.lastTick = time
    this.draw()
    this.raf = requestAnimationFrame(this.tick)
  }

  private readonly onResize = (): void => {
    this.resize()
    this.draw()
  }

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (this.dragging) {
      // A second finger: this gesture is no longer a single tap.
      this.notATap = true
      return
    }
    this.dragging = true
    this.lastX = event.clientX
    this.lastY = event.clientY
    this.downX = event.clientX
    this.downY = event.clientY
    this.downTime = performance.now()
    this.pointerId = event.pointerId ?? null
    // Primary button only (mouse button 0, touch and pen contact report 0). Non-primary pointers never select.
    this.notATap = event.isPrimary === false || (event.button ?? 0) !== 0
    try {
      this.canvas.setPointerCapture?.(event.pointerId)
    } catch {
      // The pointer may already be gone; dragging still works without capture.
    }
    this.updateLoop()
  }

  private readonly onPointerMove = (event: PointerEvent): void => {
    if (!this.dragging) return
    if (this.pointerId !== null && event.pointerId !== undefined && event.pointerId !== this.pointerId) return
    if (!this.notATap) {
      // Do not rotate until the movement exceeds the tap threshold.
      if (Math.hypot(event.clientX - this.downX, event.clientY - this.downY) <= TAP_MAX_MOVE_PX) return
      this.notATap = true
    }
    const dx = event.clientX - this.lastX
    const dy = event.clientY - this.lastY
    this.lastX = event.clientX
    this.lastY = event.clientY
    this.yaw += dx * DRAG_RADIANS_PER_PX
    this.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, this.pitch + dy * DRAG_RADIANS_PER_PX))
    this.draw()
  }

  private readonly onPointerUp = (event: PointerEvent): void => {
    if (!this.dragging) return
    if (this.pointerId !== null && event.pointerId !== undefined && event.pointerId !== this.pointerId) return
    this.dragging = false
    const isTap =
      !this.notATap &&
      Math.hypot(event.clientX - this.downX, event.clientY - this.downY) <= TAP_MAX_MOVE_PX &&
      performance.now() - this.downTime <= TAP_MAX_DURATION_MS
    this.pointerId = null
    this.updateLoop()
    if (isTap) this.selectAt(event.clientX, event.clientY)
  }

  private readonly onPointerCancel = (): void => {
    if (!this.dragging) return
    this.dragging = false
    this.pointerId = null
    this.updateLoop()
  }

  /** Maps a tap to the layer under it and reports it. Empty background reports nothing. */
  private selectAt(clientX: number, clientY: number): void {
    if (this.disposed || !this.onSelectLayer) return
    const rect = this.canvas.getBoundingClientRect()
    const ndc =
      rect.width > 0 && rect.height > 0
        ? { x: ((clientX - rect.left) / rect.width) * 2 - 1, y: -(((clientY - rect.top) / rect.height) * 2 - 1) }
        : { x: 0, y: 0 }
    const index = this.pickOverride ? this.pickOverride(ndc) : this.raycastLayer(ndc)
    if (index !== null) this.onSelectLayer(index)
  }

  private raycastLayer(ndc: { x: number; y: number }): number | null {
    if (!this.pin || this.width === 0 || this.height === 0) return null
    this.pivot.rotation.set(this.pitch, this.yaw, 0)
    this.pivot.updateMatrixWorld(true)
    this.camera.updateMatrixWorld()
    this.raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), this.camera)
    // Only the layer meshes, not recursive: the outline (a child of a layer mesh), padlock and lights are excluded.
    const layers = this.pin.children.filter((c) => typeof c.userData.layerIndex === 'number')
    return pickNearestLayer(this.raycaster.intersectObjects(layers, false))
  }

  private readonly onContextLost = (event: Event): void => {
    event.preventDefault()
  }

  private readonly onContextRestored = (): void => {
    this.dpr = 0
    this.resize()
    this.draw()
  }
}
