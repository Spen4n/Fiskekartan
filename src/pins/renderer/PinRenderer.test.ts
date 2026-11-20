import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { FLOTET_V1 } from '../../pin-design/defaults'
import { MockMap } from '../../test/maplibreMock'
import { fakeWebGL, resetFakeWebGL } from '../../test/fakeWebGL'
import * as THREE from 'three'
import { CANVAS_Z_INDEX, HIT_TOLERANCE_PX, ThreePinRenderer, type RenderPin } from './PinRenderer'

vi.mock('three', async (importOriginal) =>
  (await import('../../test/fakeWebGL')).withFakeWebGL(await importOriginal<object>()),
)

function pin(id: string, x: number, y: number, extra: Partial<RenderPin> = {}): RenderPin {
  // The mock map projects identically: lng is the pixel x, lat the pixel y.
  return { id, lng: x, lat: y, design: FLOTET_V1, isPrivate: true, popularity: 0, ...extra }
}

let rafQueue: Array<() => void>

function flushRaf() {
  const run = rafQueue
  rafQueue = []
  run.forEach((cb) => cb())
}

function setup(zoom = 12) {
  const map = new MockMap()
  map.zoom = zoom
  const renderer = new ThreePinRenderer()
  renderer.attach(map as unknown as MapLibreMap)
  baseCreated.push(renderer)
  return { map, renderer, gl: fakeWebGL.instances[0] }
}

const baseCreated: ThreePinRenderer[] = []

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  resetFakeWebGL()
  rafQueue = []
  vi.stubGlobal('requestAnimationFrame', (cb: () => void) => rafQueue.push(cb))
  vi.stubGlobal('cancelAnimationFrame', () => {
    rafQueue = []
  })
})

afterEach(() => {
  // Detach document listeners (visibilitychange) so renderers do not leak into later tests.
  baseCreated.splice(0).forEach((r) => r.dispose())
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('ThreePinRenderer', () => {
  it('adds a transparent, click-through canvas above the map canvas and below app overlays', () => {
    const { map } = setup()
    const canvas = map.container.querySelector('canvas')!
    expect(canvas.style.pointerEvents).toBe('none')
    expect(canvas.style.zIndex).toBe(CANVAS_Z_INDEX)
    expect(Number(CANVAS_Z_INDEX)).toBeLessThan(2)
    expect(fakeWebGL.instances[0].parameters).toMatchObject({ alpha: true })
  })

  it('draws in the map render event and sizes the canvas with a capped pixel ratio', () => {
    vi.stubGlobal('devicePixelRatio', 3)
    const { map, renderer, gl } = setup()
    renderer.setPins([pin('a', 100, 100)])
    renderer.setEnabled(true)
    expect(gl.setPixelRatio).toHaveBeenLastCalledWith(2)
    expect(gl.setSize).toHaveBeenLastCalledWith(800, 600, false)
    gl.render.mockClear()
    map.emit('render')
    expect(gl.render).toHaveBeenCalledTimes(1)
    expect(renderer.getVisiblePinIds()).toEqual(['a'])
  })

  it('handles a resize through the map resize event', () => {
    const { map, renderer, gl } = setup()
    renderer.setEnabled(true)
    Object.defineProperty(map.container, 'clientWidth', { value: 390, configurable: true })
    Object.defineProperty(map.container, 'clientHeight', { value: 700, configurable: true })
    map.emit('resize')
    expect(gl.setSize).toHaveBeenLastCalledWith(390, 700, false)
  })

  it('draws nothing below zoom 7 and clears at once when zooming out, restoring on the way back', () => {
    const { map, renderer, gl } = setup(12)
    renderer.setPins([pin('a', 100, 100)])
    renderer.setEnabled(true)
    const canvas = map.container.querySelector('canvas')!
    expect(canvas.style.display).toBe('')
    map.zoom = 6.9
    map.emit('render')
    expect(renderer.getVisiblePinIds()).toEqual([])
    expect(canvas.style.display).toBe('none')
    expect(gl.clear).toHaveBeenCalled()
    gl.render.mockClear()
    map.emit('render')
    expect(gl.render).not.toHaveBeenCalled()
    map.zoom = 7
    map.emit('render')
    expect(renderer.getVisiblePinIds()).toEqual(['a'])
    expect(canvas.style.display).toBe('')
  })

  it('does not draw while disabled and hides the canvas', () => {
    const { map, renderer, gl } = setup()
    renderer.setPins([pin('a', 100, 100)])
    gl.render.mockClear()
    map.emit('render')
    expect(gl.render).not.toHaveBeenCalled()
    renderer.setEnabled(true)
    renderer.setEnabled(false)
    expect(map.container.querySelector('canvas')!.style.display).toBe('none')
  })

  it('draws at most 20 pins and excludes off-screen pins', () => {
    const { renderer } = setup()
    const pins = Array.from({ length: 30 }, (_, i) => pin(`p${String(i).padStart(2, '0')}`, 300 + i * 5, 300))
    pins.push(pin('offscreen', 5000, 5000))
    renderer.setPins(pins)
    renderer.setEnabled(true)
    const ids = renderer.getVisiblePinIds()
    expect(ids).toHaveLength(20)
    expect(ids).not.toContain('offscreen')
  })

  it('adds a pin when setPins receives a new one, via one coalesced animation frame', () => {
    // Reduced motion: no spin loop, so only the invalidate frames are counted.
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    const { renderer, gl } = setup()
    renderer.setEnabled(true)
    renderer.setPins([pin('a', 100, 100)])
    renderer.setPins([pin('a', 100, 100), pin('b', 200, 200)])
    expect(rafQueue).toHaveLength(1)
    flushRaf()
    expect(renderer.getVisiblePinIds().sort()).toEqual(['a', 'b'])
    // No continuous loop: nothing is scheduled after the frame.
    expect(rafQueue).toHaveLength(0)
    gl.render.mockClear()
    renderer.invalidate()
    renderer.invalidate()
    expect(rafQueue).toHaveLength(1)
  })

  it('hit test returns the pin under the point, and nothing for an empty area', () => {
    const { renderer } = setup()
    renderer.setPins([pin('a', 400, 300), pin('b', 100, 100)])
    renderer.setEnabled(true)
    expect(renderer.pickPin({ x: 400, y: 285 })?.id).toBe('a')
    expect(renderer.pickPin({ x: 101, y: 90 })?.id).toBe('b')
    expect(renderer.pickPin({ x: 250, y: 200 })).toBeNull()
    expect(renderer.pickPin({ x: 400, y: 340 })).toBeNull()
    expect(renderer.pickPin({ x: 400, y: 285 })?.height).toBeGreaterThan(10)
  })

  it('hit test picks the pin lowest on screen when pins overlap', () => {
    const { renderer } = setup()
    renderer.setPins([pin('far', 400, 280), pin('near', 400, 290)])
    renderer.setEnabled(true)
    expect(renderer.pickPin({ x: 400, y: 275 })?.id).toBe('near')
  })

  it('picks nothing while disabled', () => {
    const { renderer } = setup()
    renderer.setPins([pin('a', 400, 300)])
    renderer.setEnabled(true)
    renderer.setEnabled(false)
    expect(renderer.pickPin({ x: 400, y: 285 })).toBeNull()
  })

  it('dispose removes the map listeners and the canvas and releases the WebGL context', () => {
    const { map, renderer, gl } = setup()
    renderer.setPins([pin('a', 100, 100)])
    renderer.setEnabled(true)
    renderer.dispose()
    const offTypes = map.off.mock.calls.map((c) => c[0])
    expect(offTypes).toEqual(expect.arrayContaining(['render', 'resize']))
    expect(map.container.querySelector('canvas')).toBeNull()
    expect(gl.dispose).toHaveBeenCalled()
    gl.render.mockClear()
    map.emit('render')
    expect(gl.render).not.toHaveBeenCalled()
  })

  it('attach throws and leaves no canvas when WebGL cannot be created', () => {
    fakeWebGL.throwOnConstruct = new Error('no webgl')
    const map = new MockMap()
    expect(() => new ThreePinRenderer().attach(map as unknown as MapLibreMap)).toThrow('no webgl')
    expect(map.container.querySelector('canvas')).toBeNull()
  })

  it('renderPreview returns a handle that draws into the given canvas and disposes it', () => {
    const { renderer } = setup()
    const canvas = document.createElement('canvas')
    const handle = renderer.renderPreview(canvas, FLOTET_V1)
    const preview = fakeWebGL.instances[1]
    expect(preview.parameters.canvas).toBe(canvas)
    handle.dispose()
    expect(preview.dispose).toHaveBeenCalledTimes(1)
  })
})

describe('map pins (style C, permanent)', () => {
  let now: number
  const created: ThreePinRenderer[] = []

  function setup() {
    const map = new MockMap()
    map.zoom = 12
    const triggerRepaint = vi.fn()
    ;(map as unknown as { triggerRepaint: () => void }).triggerRepaint = triggerRepaint
    const renderer = new ThreePinRenderer()
    renderer.attach(map as unknown as MapLibreMap)
    created.push(renderer)
    return { map, renderer, gl: fakeWebGL.instances[fakeWebGL.instances.length - 1], triggerRepaint }
  }
  function scene(gl: { render: { mock: { calls: unknown[][] } } }): THREE.Scene {
    return gl.render.mock.calls.at(-1)![0] as THREE.Scene
  }
  function sprites(s: THREE.Scene): THREE.Sprite[] {
    return s.children.filter((c): c is THREE.Sprite => c instanceof THREE.Sprite)
  }
  /** The spinning group of the first pin wrapper: wrapper > tilt > spin. */
  function groups(s: THREE.Scene) {
    const wrappers = s.children.filter((c) => c.type === 'Group')
    return wrappers.map((w) => ({ wrapper: w, tilt: w.children[0], spin: w.children[0].children[0] }))
  }
  function tick(ms = 100) {
    now += ms
    flushRaf()
  }
  function setHidden(hidden: boolean) {
    Object.defineProperty(document, 'visibilityState', { value: hidden ? 'hidden' : 'visible', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  }

  beforeEach(() => {
    now = 1000
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    setHidden(false)
  })
  afterEach(() => {
    created.splice(0).forEach((r) => r.dispose())
    setHidden(false)
  })

  it('tilts 25 degrees toward the viewer and spins by default, whatever the URL says', () => {
    window.history.replaceState(null, '', '/?pinStyle=a')
    const { renderer, gl } = setup()
    renderer.setPins([pin('a', 400, 300)])
    renderer.setEnabled(true)
    const g = groups(scene(gl))[0]
    expect(g.tilt.rotation.x).toBeCloseTo((25 * Math.PI) / 180)
    const before = g.spin.rotation.y
    tick(200)
    expect(g.spin.rotation.y).toBeGreaterThan(before)
    window.history.replaceState(null, '', '/')
  })

  it('no longer exports a style parser', async () => {
    const motion = (await import('./pinMotion')) as Record<string, unknown>
    expect(motion.parsePinStyle).toBeUndefined()
    expect(motion.PIN_STYLE).toBeUndefined()
  })

  it('redraws only the overlay at a low rate, never repaints the map, and stops on every failed condition', () => {
    const { map, renderer, gl, triggerRepaint } = setup()
    renderer.setPins([pin('a', 400, 300)])
    renderer.setEnabled(true)
    const renders = vi.fn()
    map.on('render', renders)
    gl.render.mockClear()
    tick(10) // below 1/12 s since the last draw: skipped
    expect(gl.render).not.toHaveBeenCalled()
    tick(100)
    tick(100)
    expect(gl.render).toHaveBeenCalledTimes(2)
    expect(renders).not.toHaveBeenCalled()
    expect(triggerRepaint).not.toHaveBeenCalled()

    setHidden(true)
    expect(rafQueue).toHaveLength(0)
    gl.render.mockClear()
    tick(100)
    expect(gl.render).not.toHaveBeenCalled()
    setHidden(false)
    expect(rafQueue).toHaveLength(1)

    renderer.setEnabled(false)
    expect(rafQueue).toHaveLength(0)
    renderer.setEnabled(true)
    map.zoom = 6.9
    map.emit('render') // below PROJECTION_TRANSITION_END
    expect(rafQueue).toHaveLength(0)
    map.zoom = 12
    renderer.setPins([])
    flushRaf() // the invalidate draw finds no pins
    tick(100)
    expect(rafQueue).toHaveLength(0)
    expect(triggerRepaint).not.toHaveBeenCalled()
  })

  it('under prefers-reduced-motion the pins stay static (tilted, not spinning) with no loop', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    const { renderer, gl } = setup()
    renderer.setPins([pin('a', 400, 300)])
    renderer.setEnabled(true)
    const g = groups(scene(gl))[0]
    expect(g.tilt.rotation.x).toBeCloseTo((25 * Math.PI) / 180)
    expect(g.spin.rotation.y).toBe(0)
    expect(rafQueue).toHaveLength(0)
  })

  it('draws the padlock sprite only for private pins, at the upper right of the pin box', () => {
    const { renderer, gl } = setup()
    renderer.setPins([pin('priv', 400, 300), pin('pub', 100, 100, { isPrivate: false })])
    renderer.setEnabled(true)
    const s = scene(gl)
    const locks = sprites(s)
    expect(locks).toHaveLength(1)
    const hit = renderer.pickPin({ x: 400, y: 300 })!
    expect(locks[0].position.y).toBeCloseTo(-300 + hit.height)
    expect(locks[0].position.x).toBeGreaterThan(400)
    expect(locks[0].position.x).toBeLessThan(400 + 40)
    expect(locks[0].visible).toBe(true)
    // Shared material and one texture for all padlocks.
    renderer.setPins([pin('priv', 400, 300), pin('priv2', 200, 300)])
    flushRaf()
    expect(new Set(sprites(scene(gl)).map((l) => l.material)).size).toBe(1)
    // A pin that becomes public loses its padlock.
    renderer.setPins([pin('priv', 400, 300, { isPrivate: false })])
    flushRaf()
    expect(sprites(scene(gl))).toHaveLength(0)
  })

  it('keeps the padlock out of the spin group, unaffected by spin, and out of hit testing', () => {
    const { renderer, gl } = setup()
    renderer.setPins([pin('a', 400, 300)])
    renderer.setEnabled(true)
    const s = scene(gl)
    const lock = sprites(s)[0]
    const g = groups(s)[0]
    let inSpin = false
    g.spin.traverse((o) => {
      if (o === lock) inSpin = true
    })
    expect(inSpin).toBe(false)
    expect(lock.parent).toBe(s)
    const q1 = lock.getWorldQuaternion(new THREE.Quaternion()).toArray()
    const p1 = lock.position.toArray()
    tick(500)
    const q2 = lock.getWorldQuaternion(new THREE.Quaternion()).toArray()
    expect(g.spin.rotation.y).toBeGreaterThan(0)
    expect(q2).toEqual(q1)
    expect(lock.position.toArray()).toEqual(p1)

    // Hit boxes come from the model only: same as a public pin, and the padlock area adds no hit area.
    const priv = renderer.pickPin({ x: 400, y: 300 })!
    renderer.setPins([pin('a', 400, 300, { isPrivate: false })])
    const pub = renderer.pickPin({ x: 400, y: 300 })!
    expect(priv.height).toBe(pub.height)
    const px = lock.position.x + HIT_TOLERANCE_PX + 1
    expect(renderer.pickPin({ x: px, y: 300 - priv.height })).toBeNull()
  })

  it('disposes the shared padlock texture and material with the renderer', () => {
    const { renderer, gl } = setup()
    renderer.setPins([pin('a', 400, 300)])
    renderer.setEnabled(true)
    const material = sprites(scene(gl))[0].material
    const disposeMaterial = vi.spyOn(material, 'dispose')
    const disposeTexture = vi.spyOn(material.map!, 'dispose')
    renderer.dispose()
    expect(disposeMaterial).toHaveBeenCalledTimes(1)
    expect(disposeTexture).toHaveBeenCalledTimes(1)
  })
})
