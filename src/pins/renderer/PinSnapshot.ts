// Static pin images for list rows: ONE offscreen WebGL renderer draws any number of designs one after
// another and returns each as an object URL. Same buildPin, lights and shared geometry/material caches
// as the map pins and the Pin Creator preview; no animation, no per-row context.
import * as THREE from 'three'
import type { PinDesign } from '../../pin-design/types'
import { addLights, buildPin } from './pinModel'

export interface PinSnapshotRenderer {
  /** Draws the design into the shared canvas and resolves to an object URL of the image (PNG). */
  renderPinImage(design: PinDesign, cssPx: number): Promise<string>
  /** Releases the WebGL context. Created object URLs stay valid until revoked by their owner. */
  dispose(): void
}

const FOV = 35
const PITCH = 0.25
const YAW = 0.6

class ThreeSnapshotRenderer implements PinSnapshotRenderer {
  private readonly canvas = document.createElement('canvas')
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100)
  private readonly pivot = new THREE.Group()
  private disposed = false

  constructor() {
    // Throws when WebGL is unavailable; the caller keeps the placeholder.
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, alpha: true, antialias: true, preserveDrawingBuffer: true })
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.setClearColor(0x000000, 0)
    addLights(this.scene, 'preview')
    this.scene.add(this.pivot)
  }

  async renderPinImage(design: PinDesign, cssPx: number): Promise<string> {
    if (this.disposed) throw new Error('snapshot renderer disposed')
    const px = Math.max(1, Math.round(cssPx * Math.min(window.devicePixelRatio || 1, 2)))
    this.renderer.setPixelRatio(1)
    this.renderer.setSize(px, px, false)
    this.pivot.clear()
    const pin = buildPin(design)
    const top = (pin.userData.height as number) ?? 1
    pin.position.y = -top / 2
    this.pivot.add(pin)
    this.pivot.rotation.set(PITCH, YAW, 0)
    const radius = Math.max(top / 2, 0.9) * 1.1
    const distance = radius / Math.sin((FOV * Math.PI) / 360)
    this.camera.position.set(0, 0, distance)
    this.camera.near = Math.max(distance - radius * 2, 0.05)
    this.camera.far = distance + radius * 2
    this.camera.lookAt(0, 0, 0)
    this.camera.updateProjectionMatrix()
    this.renderer.render(this.scene, this.camera)
    // Shared geometries and materials are never disposed here.
    this.pivot.clear()
    const blob = await new Promise<Blob | null>((resolve) => this.canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('snapshot failed')
    return URL.createObjectURL(blob)
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.pivot.clear()
    this.renderer.dispose()
    this.renderer.forceContextLoss?.()
  }
}

export function createPinSnapshotRenderer(): PinSnapshotRenderer {
  return new ThreeSnapshotRenderer()
}
