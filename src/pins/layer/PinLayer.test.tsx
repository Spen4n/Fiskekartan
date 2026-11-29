import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Map as MapLibreMap } from 'maplibre-gl'
import AuthProvider from '../../auth/AuthProvider'
import { MapContext } from '../../components/MapContext'
import type { AuthBackend, AuthUser, OwnPin, PinDesignBackend, PinsBackend } from '../../supabase/backend'
import { fakeWebGL, resetFakeWebGL } from '../../test/fakeWebGL'
import { MockMap, resetMaplibreMock } from '../../test/maplibreMock'
import { FLOTET_V1 } from '../../pin-design/defaults'
import type { PinDesign } from '../../pin-design/types'
import { useOwnDesign } from '../../pin-creator/OwnDesignContext'
import OwnDesignProvider from '../../pin-creator/OwnDesignProvider'
import OwnPinsProvider from '../OwnPinsProvider'
import { useOwnPins } from '../OwnPinsContext'
import PlacementStateProvider from '../placement/PlacementStateProvider'
import PinTools from '../PinTools'
import PinLayer from '../../test/OwnPinLayerFixture'

vi.mock('three', async (importOriginal) =>
  (await import('../../test/fakeWebGL')).withFakeWebGL(await importOriginal<object>()),
)

const ANN: AuthUser = { id: 'ann', email: 'ann@example.test' }

/** The mock map projects identically: longitude is the pixel x, latitude the pixel y. */
function spot(id: string, name: string, x: number, y: number, extra: Partial<OwnPin> = {}): OwnPin {
  return {
    id,
    name,
    latitude: y,
    longitude: x,
    permitRequired: 'unknown',
    visibility: 'private',
    pinType: 'normal',
    createdAt: '2026-01-01T00:00:00Z',
    ...extra,
  }
}

function fakeAuth(initial: AuthUser | null) {
  let listener: ((u: AuthUser | null) => void) | null = null
  const backend: AuthBackend = {
    getSession: vi.fn(async () => initial),
    onAuthStateChange: vi.fn((cb) => {
      listener = cb
      return () => {
        listener = null
      }
    }),
    signUp: vi.fn(async () => ({ error: null, signedIn: false })),
    signIn: vi.fn(async () => ({ error: null })),
    signOut: vi.fn(async () => ({ error: null })),
    loadOwnUsername: vi.fn(async () => 'Ann_Angler'),
  }
  return { backend, emit: (u: AuthUser | null) => act(() => listener?.(u)) }
}

function Reload() {
  const { reload } = useOwnPins()
  return (
    <button type="button" onClick={reload}>
      reload-pins
    </button>
  )
}

async function setup(
  options: { zoom?: number; mapView?: boolean; pins?: OwnPin[]; backend?: PinsBackend; withTools?: boolean } = {},
) {
  const map = new MockMap()
  map.zoom = options.zoom ?? 12
  const auth = fakeAuth(ANN)
  const backend: PinsBackend = options.backend ?? {
    createPin: vi.fn(async () => ({ pinId: 'x', error: null })),
    listOwnPins: vi.fn(async () => ({ pins: options.pins ?? [], error: null })),
    setPinVisibility: vi.fn(async () => ({ error: null })),
  }
  const view = render(
    <AuthProvider backend={auth.backend}>
      <OwnPinsProvider backend={backend}>
        <PlacementStateProvider>
          <MapContext.Provider value={{ map: map as unknown as MapLibreMap, mapView: options.mapView ?? true }}>
            {options.withTools && <PinTools />}
            <PinLayer />
            <Reload />
          </MapContext.Provider>
        </PlacementStateProvider>
      </OwnPinsProvider>
    </AuthProvider>,
  )
  return { map, auth, backend, view }
}

/** Number of pin groups currently in the renderer's scene (all removed pins are gone from it). */
function pinGroups(): number {
  const gl = fakeWebGL.instances[0]
  const scene = gl?.render.mock.calls[0]?.[0] as { children: Array<{ type: string }> } | undefined
  return scene ? scene.children.filter((c) => c.type === 'Group').length : 0
}

interface Node3 {
  type: string
  children: Node3[]
}

/** Number of shape meshes of each pin in the scene (the padlock is a separate 2D sprite). */
function meshCounts(): number[] {
  const scene = fakeWebGL.instances[0]?.render.mock.calls.at(-1)?.[0] as Node3 | undefined
  if (!scene) return []
  return scene.children
    .filter((c) => c.type === 'Group')
    .map((wrapper) => wrapper.children[0].children[0].children[0].children.filter((m) => m.type === 'Mesh').length)
}

const designOf = (shapes: number): PinDesign => ({
  ...FLOTET_V1,
  shapes: Array.from({ length: shapes }, () => ({ shape: 'cube', color: 5, size: 'M', rotX: 0, rotY: 0, gapAbove: 0 })),
})

function click(map: MockMap, x: number, y: number) {
  fireEvent.pointerDown(document.body, { pointerType: 'touch', clientX: x, clientY: y })
  act(() =>
    map.emit('click', {
      lngLat: { lng: 18, lat: 59 },
      point: { x, y },
      originalEvent: { clientX: x, clientY: y, preventDefault: vi.fn() },
    }),
  )
}

beforeEach(() => {
  // jsdom has no 2D canvas; the renderer draws its padlock icon into one.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  resetMaplibreMock()
  resetFakeWebGL()
})
afterEach(() => {
  resetMaplibreMock()
  resetFakeWebGL()
  vi.restoreAllMocks()
})

function SaveButton({ design }: { design: PinDesign }) {
  const { save } = useOwnDesign()
  return (
    <button type="button" onClick={() => void save(design)}>
      save-design
    </button>
  )
}

describe('PinLayer own design', () => {
  async function setupDesign(pins: OwnPin[], stored: PinDesign) {
    const map = new MockMap()
    map.zoom = 12
    const auth = fakeAuth(ANN)
    const pinsBackend: PinsBackend = {
      createPin: vi.fn(),
      setPinVisibility: vi.fn(async () => ({ error: null })),
      listOwnPins: vi.fn(async () => ({ pins, error: null })),
    }
    const designBackend: PinDesignBackend = {
      getOwnDesign: vi.fn(async () => ({ design: stored as unknown, error: null })),
      saveOwnDesign: vi.fn(async () => ({ error: null })),
    }
    render(
      <AuthProvider backend={auth.backend}>
        <OwnDesignProvider backend={designBackend}>
          <OwnPinsProvider backend={pinsBackend}>
            <PlacementStateProvider>
              <MapContext.Provider value={{ map: map as unknown as MapLibreMap, mapView: true }}>
                <PinLayer />
                <SaveButton design={designOf(2)} />
              </MapContext.Provider>
            </PlacementStateProvider>
          </OwnPinsProvider>
        </OwnDesignProvider>
      </AuthProvider>,
    )
  }

  it('draws normal pins with the own design, keeps Flötet for favourite copies and updates after a save', async () => {
    await setupDesign(
      [spot('a', 'Alpha', 400, 300), spot('b', 'Copy', 200, 200, { pinType: 'favorite' })],
      designOf(1),
    )
    await waitFor(() => expect([...meshCounts()].sort()).toEqual([1, 3]))
    fireEvent.click(screen.getByText('save-design'))
    await waitFor(() => expect([...meshCounts()].sort()).toEqual([2, 3]))
  })
})

describe('PinLayer', () => {
  it('draws own spots as 3D pins in Flat_Map_Mode', async () => {
    await setup({ pins: [spot('a', 'Alpha', 400, 300)] })
    await waitFor(() => expect(pinGroups()).toBe(1))
  })

  it('draws nothing below zoom 7 and when not in Map_View, and appears when zooming in', async () => {
    const { map } = await setup({ zoom: 6, pins: [spot('a', 'Alpha', 400, 300)] })
    await waitFor(() => expect(fakeWebGL.instances).toHaveLength(1))
    expect(pinGroups()).toBe(0)
    act(() => map.emitZoom(7))
    await waitFor(() => expect(pinGroups()).toBe(1))
    act(() => map.emitZoom(6.5))
    await waitFor(() => expect(pinGroups()).toBe(0))
  })

  it('draws nothing when the map is not in Map_View', async () => {
    await setup({ mapView: false, pins: [spot('a', 'Alpha', 400, 300)] })
    await waitFor(() => expect(fakeWebGL.instances).toHaveLength(1))
    expect(pinGroups()).toBe(0)
  })

  it('shows a newly saved spot after the own pins reload', async () => {
    const listOwnPins = vi
      .fn()
      .mockResolvedValueOnce({ pins: [spot('a', 'Alpha', 400, 300)], error: null })
      .mockResolvedValue({ pins: [spot('a', 'Alpha', 400, 300), spot('b', 'Beta', 200, 200)], error: null })
    await setup({
      backend: { createPin: vi.fn(), listOwnPins, setPinVisibility: vi.fn(async () => ({ error: null })) },
    })
    await waitFor(() => expect(pinGroups()).toBe(1))
    fireEvent.click(screen.getByText('reload-pins'))
    await waitFor(() => expect(pinGroups()).toBe(2))
  })

  it('shows no pins after sign-out and closes the info card', async () => {
    const { map, auth } = await setup({ pins: [spot('a', 'Alpha', 400, 300)] })
    await waitFor(() => expect(pinGroups()).toBe(1))
    click(map, 400, 290)
    expect(screen.getByRole('dialog', { name: 'Fishing spot' })).toBeTruthy()
    await auth.emit(null)
    await waitFor(() => expect(pinGroups()).toBe(0))
    expect(screen.queryByRole('dialog', { name: 'Fishing spot' })).toBeNull()
  })

  it('click on a pin opens a card with the name and the permit text; Escape and Close close it', async () => {
    const user = userEvent.setup()
    const { map } = await setup({ pins: [spot('a', 'Alpha', 400, 300, { permitRequired: 'unknown' })] })
    await waitFor(() => expect(pinGroups()).toBe(1))
    click(map, 400, 290)
    const card = screen.getByRole('dialog', { name: 'Fishing spot' })
    expect(card.textContent).toContain('Alpha')
    expect(card.textContent).toContain("Fishing permit: Don't know")
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Fishing spot' })).toBeNull()
    click(map, 400, 290)
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog', { name: 'Fishing spot' })).toBeNull()
  })

  it.each([
    ['yes', 'Fishing permit: Yes'],
    ['no', 'Fishing permit: No'],
  ] as const)('shows the permit text for %s', async (permit, text) => {
    const { map } = await setup({ pins: [spot('a', 'Alpha', 400, 300, { permitRequired: permit })] })
    await waitFor(() => expect(pinGroups()).toBe(1))
    click(map, 400, 290)
    expect(screen.getByRole('dialog', { name: 'Fishing spot' }).textContent).toContain(text)
  })

  it('a click on an empty area opens nothing and closes an open card', async () => {
    const { map } = await setup({ pins: [spot('a', 'Alpha', 400, 300)] })
    await waitFor(() => expect(pinGroups()).toBe(1))
    click(map, 100, 500)
    expect(screen.queryByRole('dialog', { name: 'Fishing spot' })).toBeNull()
    click(map, 400, 290)
    expect(screen.getByRole('dialog', { name: 'Fishing spot' })).toBeTruthy()
    click(map, 100, 500)
    expect(screen.queryByRole('dialog', { name: 'Fishing spot' })).toBeNull()
  })

  it('a click in placement mode goes to placement only and does not open pin info', async () => {
    const user = userEvent.setup()
    const { map } = await setup({ pins: [spot('a', 'Alpha', 400, 300)], withTools: true })
    await waitFor(() => expect(pinGroups()).toBe(1))
    await user.click(await screen.findByRole('button', { name: 'Place a fishing spot' }))
    await waitFor(() => expect(map.on.mock.calls.some((c) => c[0] === 'click')).toBe(true))
    click(map, 400, 290)
    expect(screen.getByRole('dialog', { name: 'Add Fishing Spot' })).toBeTruthy()
    expect(screen.queryByRole('dialog', { name: 'Fishing spot' })).toBeNull()
  })

  it('sets a pointer cursor while the mouse is over a pin', async () => {
    const { map } = await setup({ pins: [spot('a', 'Alpha', 400, 300)] })
    await waitFor(() => expect(pinGroups()).toBe(1))
    act(() => map.emit('mousemove', { point: { x: 400, y: 290 } }))
    await waitFor(() => expect(map.canvas.style.cursor).toBe('pointer'))
    act(() => map.emit('mousemove', { point: { x: 10, y: 10 } }))
    await waitFor(() => expect(map.canvas.style.cursor).toBe(''))
  })

  it('renders nothing and keeps the app working when the renderer cannot be created', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    fakeWebGL.throwOnConstruct = new Error('WebGL context failed')
    const { map } = await setup({ pins: [spot('a', 'Alpha', 400, 300)], withTools: true })
    await waitFor(() => expect(error).toHaveBeenCalledTimes(1))
    expect(fakeWebGL.instances).toHaveLength(0)
    expect(map.container.querySelector('canvas')).toBeNull()
    click(map, 400, 290)
    expect(screen.queryByRole('dialog', { name: 'Fishing spot' })).toBeNull()
    expect(await screen.findByRole('button', { name: 'My Fishing Spots' })).toBeTruthy()
  })

  it('on unmount removes the canvas and the map listeners', async () => {
    const { map, view } = await setup({ pins: [spot('a', 'Alpha', 400, 300)] })
    await waitFor(() => expect(map.container.querySelector('canvas')).not.toBeNull())
    view.unmount()
    expect(map.container.querySelector('canvas')).toBeNull()
    const offTypes = map.off.mock.calls.map((c) => c[0])
    expect(offTypes).toEqual(expect.arrayContaining(['render', 'resize', 'click']))
  })
})
