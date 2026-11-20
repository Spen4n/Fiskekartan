import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FLOTET_V1 } from '../../pin-design/defaults'
import { fakeWebGL, resetFakeWebGL } from '../../test/fakeWebGL'
import { geometryCacheSize } from './geometryCache'
import { PinPreview, pickNearestLayer, TAP_MAX_DURATION_MS, TAP_MAX_MOVE_PX } from './PinPreview'

vi.mock('three', async (importOriginal) =>
  (await import('../../test/fakeWebGL')).withFakeWebGL(await importOriginal<object>()),
)

let rafQueue: Array<(t: number) => void>
let observers: Array<{ observe: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }>

function canvasWithSize(w = 300, h = 200): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  Object.defineProperty(canvas, 'clientWidth', { value: w })
  Object.defineProperty(canvas, 'clientHeight', { value: h })
  return canvas
}

beforeEach(() => {
  resetFakeWebGL()
  rafQueue = []
  observers = []
  vi.stubGlobal('requestAnimationFrame', (cb: (t: number) => void) => rafQueue.push(cb))
  vi.stubGlobal('cancelAnimationFrame', () => {
    rafQueue = []
  })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn()
      disconnect = vi.fn()
      constructor() {
        observers.push(this)
      }
    },
  )
})
afterEach(() => vi.unstubAllGlobals())

describe('PinPreview', () => {
  it('draws once on creation, caps the pixel ratio at 2 and uses only shared geometries', () => {
    vi.stubGlobal('devicePixelRatio', 3)
    new PinPreview(canvasWithSize(), FLOTET_V1)
    const gl = fakeWebGL.instances[0]
    expect(gl.setPixelRatio).toHaveBeenLastCalledWith(2)
    expect(gl.setSize).toHaveBeenLastCalledWith(300, 200, false)
    expect(gl.render).toHaveBeenCalledTimes(1)
    expect(geometryCacheSize()).toBeLessThanOrEqual(9)
    expect(rafQueue).toHaveLength(0) // no loop without the turntable
  })

  it('redraws on update (with an outline on the selected layer) and on drag, not otherwise', () => {
    const canvas = canvasWithSize()
    const preview = new PinPreview(canvas, FLOTET_V1)
    const gl = fakeWebGL.instances[0]
    gl.render.mockClear()
    preview.update(FLOTET_V1, 1)
    expect(gl.render).toHaveBeenCalledTimes(1)
    canvas.dispatchEvent(new MouseEvent('pointerdown', { clientX: 10, clientY: 10 }))
    canvas.dispatchEvent(new MouseEvent('pointermove', { clientX: 40, clientY: 20 }))
    expect(gl.render).toHaveBeenCalledTimes(2)
    canvas.dispatchEvent(new MouseEvent('pointerup'))
    canvas.dispatchEvent(new MouseEvent('pointermove', { clientX: 90, clientY: 90 }))
    expect(gl.render).toHaveBeenCalledTimes(2)
  })

  it('runs an idle turntable only when enabled and stops when disabled', () => {
    const preview = new PinPreview(canvasWithSize(), FLOTET_V1, { turntable: true })
    expect(rafQueue).toHaveLength(1)
    const gl = fakeWebGL.instances[0]
    gl.render.mockClear()
    rafQueue.shift()!(100)
    expect(rafQueue).toHaveLength(1)
    preview.setTurntable(false)
    expect(rafQueue).toHaveLength(0)
  })

  it('removes its listeners, observer and renderer on dispose, and never disposes shared caches', () => {
    const canvas = canvasWithSize()
    const remove = vi.spyOn(canvas, 'removeEventListener')
    const preview = new PinPreview(canvas, FLOTET_V1, { turntable: true })
    const before = geometryCacheSize()
    preview.dispose()
    const removed = remove.mock.calls.map((c) => c[0])
    expect(removed).toEqual(
      expect.arrayContaining(['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'webglcontextlost', 'webglcontextrestored']),
    )
    expect(observers[0].disconnect).toHaveBeenCalled()
    const gl = fakeWebGL.instances[0]
    expect(gl.dispose).toHaveBeenCalledTimes(1)
    expect(rafQueue).toHaveLength(0)
    expect(geometryCacheSize()).toBe(before)
    gl.render.mockClear()
    canvas.dispatchEvent(new MouseEvent('pointermove'))
    preview.update(FLOTET_V1, 0)
    expect(gl.render).not.toHaveBeenCalled()
  })

  describe('tap to select a layer', () => {
    const press = (c: HTMLCanvasElement, type: string, x: number, y: number) =>
      c.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y }))

    it('a short tap within the threshold reports the hit layer and does not rotate', () => {
      const canvas = canvasWithSize()
      const onSelectLayer = vi.fn()
      const pick = vi.fn(() => 2)
      new PinPreview(canvas, FLOTET_V1, { onSelectLayer, pickLayerAt: pick })
      const gl = fakeWebGL.instances[0]
      gl.render.mockClear()
      press(canvas, 'pointerdown', 50, 50)
      press(canvas, 'pointermove', 50 + TAP_MAX_MOVE_PX, 50)
      press(canvas, 'pointerup', 50 + TAP_MAX_MOVE_PX, 50)
      expect(onSelectLayer).toHaveBeenCalledExactlyOnceWith(2)
      expect(gl.render).not.toHaveBeenCalled()
    })

    it('a drag beyond the threshold rotates and never selects', () => {
      const canvas = canvasWithSize()
      const onSelectLayer = vi.fn()
      new PinPreview(canvas, FLOTET_V1, { onSelectLayer, pickLayerAt: () => 1 })
      const gl = fakeWebGL.instances[0]
      gl.render.mockClear()
      press(canvas, 'pointerdown', 50, 50)
      press(canvas, 'pointermove', 50 + TAP_MAX_MOVE_PX + 1, 50)
      press(canvas, 'pointerup', 50, 50) // back at the start still counts as a drag
      expect(gl.render).toHaveBeenCalledTimes(1)
      expect(onSelectLayer).not.toHaveBeenCalled()
    })

    it('a long press does not select', () => {
      const canvas = canvasWithSize()
      const onSelectLayer = vi.fn()
      new PinPreview(canvas, FLOTET_V1, { onSelectLayer, pickLayerAt: () => 1 })
      const now = vi.spyOn(performance, 'now')
      now.mockReturnValueOnce(1000)
      press(canvas, 'pointerdown', 50, 50)
      now.mockReturnValueOnce(1000 + TAP_MAX_DURATION_MS + 1)
      press(canvas, 'pointerup', 50, 50)
      expect(onSelectLayer).not.toHaveBeenCalled()
      now.mockRestore()
    })

    it('a tap on empty background selects nothing', () => {
      const canvas = canvasWithSize()
      const onSelectLayer = vi.fn()
      new PinPreview(canvas, FLOTET_V1, { onSelectLayer, pickLayerAt: () => null })
      press(canvas, 'pointerdown', 5, 5)
      press(canvas, 'pointerup', 5, 5)
      expect(onSelectLayer).not.toHaveBeenCalled()
    })

    it('raycasts the real layer meshes: centre hits a layer, a corner hits nothing', () => {
      const canvas = canvasWithSize(300, 200)
      canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 300, height: 200, right: 300, bottom: 200, x: 0, y: 0, toJSON: () => ({}) })
      const onSelectLayer = vi.fn()
      new PinPreview(canvas, FLOTET_V1, { onSelectLayer })
      press(canvas, 'pointerdown', 150, 100)
      press(canvas, 'pointerup', 150, 100)
      expect(onSelectLayer).toHaveBeenCalledTimes(1)
      expect([0, 1, 2]).toContain(onSelectLayer.mock.calls[0][0])
      onSelectLayer.mockClear()
      press(canvas, 'pointerdown', 2, 2)
      press(canvas, 'pointerup', 2, 2)
      expect(onSelectLayer).not.toHaveBeenCalled()
    })
  })

  it('pickNearestLayer returns the nearest tagged hit and ignores untagged objects', () => {
    const hit = (distance: number, layerIndex?: number) => ({
      distance,
      object: { userData: layerIndex === undefined ? {} : { layerIndex } },
    })
    expect(pickNearestLayer([hit(5, 0), hit(2, 2), hit(3, 1)])).toBe(2)
    expect(pickNearestLayer([hit(1), hit(4, 1)])).toBe(1) // an untagged object (outline) is skipped
    expect(pickNearestLayer([])).toBeNull()
    expect(pickNearestLayer([hit(1)])).toBeNull()
  })

  it('throws when WebGL cannot be created', () => {
    fakeWebGL.throwOnConstruct = new Error('no webgl')
    expect(() => new PinPreview(canvasWithSize(), FLOTET_V1)).toThrow('no webgl')
  })
})
