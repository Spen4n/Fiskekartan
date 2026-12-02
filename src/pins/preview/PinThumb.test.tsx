import { act, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { FLOTET_V1 } from '../../pin-design/defaults'
import type { PinDesign } from '../../pin-design/types'
import { fakeWebGL, resetFakeWebGL } from '../../test/fakeWebGL'
import type { MapSpot, MapZonesBackend } from '../zones/mapZonesApi'
import { createMapZonesBackend } from '../zones/mapZonesApi'
import ZonePanel from '../zones/ZonePanel'
import { clearPinThumbnails, resetPinThumbnailsForTests } from './pinThumbnails'

vi.mock('three', async (importOriginal) =>
  (await import('../../test/fakeWebGL')).withFakeWebGL(await importOriginal<object>()),
)
vi.mock('../popup/PinSlot3D', () => ({ default: () => <canvas /> }))

const designB: PinDesign = { ...FLOTET_V1, shapes: FLOTET_V1.shapes.slice(0, 1) }
const designCopy: PinDesign = { ...FLOTET_V1, shapes: FLOTET_V1.shapes.slice(0, 2) }

let observers: Array<{ el: Element; cb: IntersectionObserverCallback }> = []
let urlCount = 0
const show = (el: Element) => act(() => {
  for (const o of observers) if (o.el === el) o.cb([{ isIntersecting: true, target: el } as IntersectionObserverEntry], {} as IntersectionObserver)
})
const thumbs = () => [...document.querySelectorAll('.pin-thumb')]

beforeEach(() => {
  observers = []
  urlCount = 0
  resetFakeWebGL()
  resetPinThumbnailsForTests()
  vi.stubGlobal('IntersectionObserver', class {
    cb: IntersectionObserverCallback
    constructor(cb: IntersectionObserverCallback) { this.cb = cb }
    observe(el: Element) { observers.push({ el, cb: this.cb }) }
    disconnect() {}
    unobserve() {}
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(cb => cb(new Blob(['x'])))
  URL.createObjectURL = vi.fn(() => 'blob:thumb-' + ++urlCount)
  URL.revokeObjectURL = vi.fn()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  resetPinThumbnailsForTests()
  resetFakeWebGL()
})

const spot = (id: string, over: Partial<MapSpot> = {}) =>
  ({ id, name: 'Spot ' + id, isOwn: false, visibility: 'public', ...over }) as MapSpot
function mount(spots: MapSpot[], designs: Record<string, PinDesign>, gate?: Promise<void>) {
  const backend: MapZonesBackend = {
    list: vi.fn(),
    detail: vi.fn(async () => ({ leader: spot('lead'), spots, species: [], total: spots.length, next: null })),
    designs: vi.fn(async () => { await gate; return new Map(Object.entries(designs)) }),
  }
  return render(<ZonePanel backend={backend} frame={{ cells: [], zones: [] }} filter={1} zone={1} onOpen={vi.fn()} onClose={vi.fn()} />)
}
const three = [spot('a'), spot('b'), spot('c')]
const sharedDesigns = { a: FLOTET_V1, b: FLOTET_V1, c: designB }

it('uses one shared renderer for many rows and renders identical designs once', async () => {
  mount(three, sharedDesigns)
  await screen.findByText('Spot a')
  await waitFor(() => expect(thumbs()).toHaveLength(3))
  thumbs().forEach(show)
  await waitFor(() => expect(document.querySelectorAll('.pin-thumb img')).toHaveLength(3))
  expect(fakeWebGL.instances).toHaveLength(1)
  expect(fakeWebGL.instances[0].render).toHaveBeenCalledTimes(2)
  const srcs = [...document.querySelectorAll('.pin-thumb img')].map(i => i.getAttribute('src'))
  expect(srcs[0]).toBe(srcs[1])
  expect(srcs[2]).not.toBe(srcs[0])
})

it('renders only rows that have become visible', async () => {
  mount(three, sharedDesigns)
  await screen.findByText('Spot a')
  await waitFor(() => expect(thumbs()).toHaveLength(3))
  expect(fakeWebGL.instances).toHaveLength(0)
  show(thumbs()[2])
  await waitFor(() => expect(document.querySelectorAll('.pin-thumb img')).toHaveLength(1))
  expect(fakeWebGL.instances[0].render).toHaveBeenCalledTimes(1)
  expect(thumbs()[0].querySelector('img')).toBeNull()
})

it('shows a placeholder until the image is ready', async () => {
  let release!: () => void
  mount(three, sharedDesigns, new Promise<void>(r => { release = r }))
  await screen.findByText('Spot a')
  thumbs().forEach(show)
  expect(document.querySelectorAll('.pin-thumb img')).toHaveLength(0)
  expect(thumbs()).toHaveLength(3)
  release()
  await waitFor(() => expect(document.querySelectorAll('.pin-thumb img')).toHaveLength(3))
})

it('disposes the shared renderer when the panel closes', async () => {
  const view = mount(three, sharedDesigns)
  await screen.findByText('Spot a')
  thumbs().forEach(show)
  await waitFor(() => expect(document.querySelectorAll('.pin-thumb img')).toHaveLength(3))
  view.unmount()
  expect(fakeWebGL.instances[0].dispose).toHaveBeenCalled()
})

it('renders a copy from its own snapshot design and drops images on sign-out', async () => {
  mount([spot('a'), spot('copy', { isOwn: true })], { a: FLOTET_V1, copy: designCopy })
  await screen.findByText('Spot a')
  thumbs().forEach(show)
  await waitFor(() => expect(document.querySelectorAll('.pin-thumb img')).toHaveLength(2))
  expect(fakeWebGL.instances[0].render).toHaveBeenCalledTimes(2)
  clearPinThumbnails()
  expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2)
})

it('designs() maps owner designs and copy snapshots from get_pin_owner_info and falls back on invalid data', async () => {
  const rpc = vi.fn(() => ({ abortSignal: async () => ({ error: null, data: [
    { pin_id: 'n', design_data: designB }, { pin_id: 'copy', design_data: designCopy }, { pin_id: 'bad', design_data: { nope: 1 } },
  ] }) }))
  const backend = createMapZonesBackend({ rpc } as never)
  const map = await backend.designs!(['n', 'copy', 'bad'], new AbortController().signal)
  expect(rpc).toHaveBeenCalledWith('get_pin_owner_info', { p_pin_ids: ['n', 'copy', 'bad'] })
  expect(map.get('n')).toEqual(designB)
  expect(map.get('copy')).toEqual(designCopy)
  expect(map.get('bad')).toEqual(FLOTET_V1)
})
