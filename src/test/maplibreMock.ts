import { vi } from 'vitest'

/**
 * Shared maplibre-gl mock (no WebGL). Usage in a test file:
 *
 *   vi.mock('maplibre-gl', async () => (await import('../test/maplibreMock')).createMaplibreMock())
 *
 * Then `import { MockMap, failNextMapConstruction } from '../test/maplibreMock'`.
 */

type Listener = (event?: unknown) => void

export class GPUInitializationError extends Error {
  constructor(message = 'WebGL2 is not available') {
    super(message)
    this.name = 'GPUInitializationError'
  }
}

let nextConstructionError: Error | null = null

/** Makes the next `new MockMap()` throw the given error (default: GPUInitializationError). */
export function failNextMapConstruction(error: Error = new GPUInitializationError()): void {
  nextConstructionError = error
}

export class MockMap {
  /** Every constructed instance, oldest first. Cleared by `resetMaplibreMock()`. */
  static instances: MockMap[] = []

  options: unknown
  zoom = 0
  center: { lng: number; lat: number } = { lng: 0, lat: 0 }
  private listeners = new Map<string, Set<Listener>>()

  constructor(options?: unknown) {
    if (nextConstructionError) {
      const error = nextConstructionError
      nextConstructionError = null
      throw error
    }
    this.options = options
    MockMap.instances.push(this)
  }

  on = vi.fn((type: string, listener: Listener) => {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set())
    this.listeners.get(type)!.add(listener)
    return this
  })

  off = vi.fn((type: string, listener: Listener) => {
    this.listeners.get(type)?.delete(listener)
    return this
  })

  once = vi.fn((type: string, listener: Listener) => {
    const wrapper: Listener = (event) => {
      this.listeners.get(type)?.delete(wrapper)
      listener(event)
    }
    return this.on(type, wrapper)
  })

  setMinZoom = vi.fn()
  setMaxZoom = vi.fn()
  getZoom = vi.fn(() => this.zoom)
  setZoom = vi.fn((zoom: number) => {
    this.zoom = zoom
    return this
  })
  getCenter = vi.fn(() => ({ ...this.center }))
  easeTo = vi.fn()
  flyTo = vi.fn()
  jumpTo = vi.fn()
  stop = vi.fn(() => this)
  remove = vi.fn()
  /** Container with a fixed size (jsdom has no layout). Tests may redefine clientWidth/clientHeight. */
  container = (() => {
    const el = document.createElement('div')
    Object.defineProperty(el, 'clientWidth', { value: 800, configurable: true })
    Object.defineProperty(el, 'clientHeight', { value: 600, configurable: true })
    return el
  })()
  canvas = document.createElement('canvas')
  getContainer = vi.fn(() => this.container)
  getCanvas = vi.fn(() => this.canvas)
  /** Identity projection by default: lng is the pixel x and lat the pixel y. Override per test. */
  project = vi.fn((lngLat: [number, number]) => ({ x: lngLat[0], y: lngLat[1] }))
  /** Small invertible flat viewport for geographic query tests, independent of the renderer fixture. */
  unproject = vi.fn(([x, y]: [number, number]) => ({ lng: this.center.lng + (x - 400) / 200, lat: this.center.lat + (300 - y) / 200 }))
  setProjection = vi.fn()
  addControl = vi.fn()
  /** Sources by id; tests may add entries. */
  sources = new Map<string, unknown>()
  getSource = vi.fn((id: string) => this.sources.get(id))

  /** Test helper: fire an event to all registered listeners. */
  emit(type: string, event: unknown = { type }): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener(event)
  }

  /** Test helper: set the zoom and fire a `zoom` event. */
  emitZoom(zoom: number): void {
    this.zoom = zoom
    this.emit('zoom')
  }
}

export class MockNavigationControl {
  options: unknown
  constructor(options?: unknown) {
    this.options = options
  }
}

export const setWorkerUrl = vi.fn()

export function resetMaplibreMock(): void {
  MockMap.instances = []
  nextConstructionError = null
  setWorkerUrl.mockClear()
}

/** Factory for `vi.mock('maplibre-gl', ...)`. Mirrors the named exports the app uses. */
export function createMaplibreMock() {
  return {
    Map: MockMap,
    NavigationControl: MockNavigationControl,
    GPUInitializationError,
    setWorkerUrl,
  }
}
