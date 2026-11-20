import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { FLOTET_V1 } from '../../pin-design/defaults'
import { MockMap } from '../../test/maplibreMock'
import { fakeWebGL, resetFakeWebGL } from '../../test/fakeWebGL'
import { CANVAS_Z_INDEX, ThreePinRenderer, type RenderPin } from './PinRenderer'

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
  return { map, renderer, gl: fakeWebGL.instances[0] }
}

beforeEach(() => {
  resetFakeWebGL()
  rafQueue = []
  vi.stubGlobal('requestAnimationFrame', (cb: () => void) => rafQueue.push(cb))
  vi.stubGlobal('cancelAnimationFrame', () => {
    rafQueue = []
  })
})

afterEach(() => {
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

// Temporary pin-style comparison (?pinStyle=a|b|c|d).
describe('pin styles B and C', () => {
  let now: number
  const created: ThreePinRenderer[] = []
  function setupStyle(style: 'a' | 'b' | 'c' | 'd') {
    const map = new MockMap()
    map.zoom = 12
    const triggerRepaint = vi.fn()
    ;(map as unknown as { triggerRepaint: () => void }).triggerRepaint = triggerRepaint
    const renderer = new ThreePinRenderer(style)
    renderer.attach(map as unknown as MapLibreMap)
    created.push(renderer)
    return { map, renderer, gl: fakeWebGL.instances[fakeWebGL.instances.length - 1], triggerRepaint }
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
    setHidden(false)
  })
  afterEach(() => {
    created.splice(0).forEach((r) => r.dispose())
    setHidden(false)
  })

  it.each(['c', 'd'] as const)('%s redraws only the overlay at a low rate, never repaints the map, and stops on every failed condition', (style) => {
    const { map, renderer, gl, triggerRepaint } = setupStyle(style)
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
    renderer.setPins([])
    flushRaf() // the invalidate draw finds no pins
    tick(100)
    expect(rafQueue).toHaveLength(0)

    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    renderer.setPins([pin('a', 400, 300)])
    flushRaf()
    expect(rafQueue).toHaveLength(0)
  })

  it('A and B never start a loop while idle', () => {
    for (const style of ['a', 'b'] as const) {
      const { renderer } = setupStyle(style)
      renderer.setPins([pin('a', 400, 300)])
      renderer.setEnabled(true)
      expect(rafQueue).toHaveLength(0)
    }
  })

  it('B tilts toward the viewer yet keeps the base anchored at the projected point', () => {
    const { renderer } = setupStyle('b')
    renderer.setPins([pin('a', 400, 300)])
    renderer.setEnabled(true)
    const hit = renderer.pickPin({ x: 400, y: 300 })
    expect(hit).toMatchObject({ id: 'a', x: 400, y: 300 })
    expect(hit!.height).toBeGreaterThan(10)
    expect(renderer.pickPin({ x: 400, y: 300 - hit!.height + 2 })?.id).toBe('a')
    expect(renderer.pickPin({ x: 400, y: 300 - hit!.height - 20 })).toBeNull()
  })
})