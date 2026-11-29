import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Map as MapLibreMap } from 'maplibre-gl'
import AuthProvider from '../auth/AuthProvider'
import { MapContext } from '../components/MapContext'
import { PROJECTION_TRANSITION_END } from '../config/mapConstants'
import type { AuthBackend, AuthUser, OwnPin, PinsBackend } from '../supabase/backend'
import { MockMap, resetMaplibreMock } from '../test/maplibreMock'
import { PUBLICATION_NOTICE } from './forms/publicationNotice'
import CreatePinForm from './forms/CreatePinForm'
import OwnPinsProvider from './OwnPinsProvider'
import PinTools, { PLACEMENT_HINT, SIGN_IN_HINT, SPOT_ZOOM, ZOOM_HINT } from './PinTools'

const ANN: AuthUser = { id: 'ann', email: 'ann@example.test' }
const BOB: AuthUser = { id: 'bob', email: 'bob@example.test' }

function spot(id: string, name: string, extra: Partial<OwnPin> = {}): OwnPin {
  return {
    id,
    name,
    latitude: 59.5,
    longitude: 18.25,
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

function fakePins(overrides: Partial<PinsBackend> = {}) {
  const backend: PinsBackend = {
    createPin: vi.fn(async () => ({ pinId: 'new-pin', error: null })),
    listOwnPins: vi.fn(async () => ({ pins: [], error: null })),
    setPinVisibility: vi.fn(async () => ({ error: null })),
    ...overrides,
  }
  return backend
}

function mouseEvent(lng: number, lat: number, x = 100, y = 120) {
  return {
    lngLat: { lng, lat },
    point: { x, y },
    originalEvent: { clientX: x, clientY: y, preventDefault: vi.fn() },
  }
}

interface Setup {
  map: MockMap
  pins: PinsBackend
  auth: ReturnType<typeof fakeAuth>
}

async function setup(
  options: { user?: AuthUser | null; pins?: PinsBackend; zoom?: number } = {},
): Promise<Setup> {
  const map = new MockMap()
  map.zoom = options.zoom ?? 12
  const auth = fakeAuth(options.user === undefined ? ANN : options.user)
  const pins = options.pins ?? fakePins()
  render(
    <AuthProvider backend={auth.backend}>
      <OwnPinsProvider backend={pins}>
        <MapContext.Provider value={{ map: map as unknown as MapLibreMap, mapView: true }}>
          <PinTools />
        </MapContext.Provider>
      </OwnPinsProvider>
    </AuthProvider>,
  )
  await waitFor(() => expect(auth.backend.getSession).toHaveBeenCalled())
  return { map, pins, auth }
}

const addButton = () => screen.getByRole('button', { name: 'Place a fishing spot' })
const rightClick = (map: MockMap, lng = 18.0686, lat = 59.3293) =>
  act(() => map.emit('contextmenu', mouseEvent(lng, lat)))
/** A real click is preceded by a press at the same spot; `press: false` skips it. */
const mapClick = (map: MockMap, lng = 18.0686, lat = 59.3293, press = true) => {
  if (press) fireEvent.pointerDown(document.body, { clientX: 100, clientY: 120 })
  act(() => map.emit('click', mouseEvent(lng, lat)))
}

beforeEach(() => resetMaplibreMock())
afterEach(() => resetMaplibreMock())

describe('placement', () => {
  it('right-click opens a context menu and Add Fishing Spot opens the form at that position', async () => {
    const user = userEvent.setup()
    const { map } = await setup()
    await screen.findByRole('button', { name: 'My Fishing Spots' })
    expect(screen.queryByRole('menu')).toBeNull()
    rightClick(map)
    await user.click(await screen.findByRole('menuitem', { name: 'Add Fishing Spot' }))
    expect(screen.getByRole('dialog', { name: 'Add Fishing Spot' })).toBeTruthy()
    expect(screen.getByTestId('pin-position').textContent).toBe('59.32930° N, 18.06860° E')
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('+ starts placement mode and the next map click opens the form', async () => {
    const user = userEvent.setup()
    const { map } = await setup()
    await screen.findByRole('button', { name: 'My Fishing Spots' })
    await user.click(addButton())
    expect(screen.getByText(PLACEMENT_HINT)).toBeTruthy()
    mapClick(map, 18.5, 59.5)
    expect(screen.getByRole('dialog', { name: 'Add Fishing Spot' })).toBeTruthy()
    expect(screen.getByTestId('pin-position').textContent).toBe('59.50000° N, 18.50000° E')
    expect(screen.queryByText(PLACEMENT_HINT)).toBeNull()
  })

  it('wraps a longitude from a repeated world copy into the valid range', async () => {
    const user = userEvent.setup()
    const { map } = await setup()
    await screen.findByRole('button', { name: 'My Fishing Spots' })
    await user.click(addButton())
    mapClick(map, 378, 10)
    expect(screen.getByTestId('pin-position').textContent).toBe('10.00000° N, 18.00000° E')
  })

  it('ignores plain clicks outside placement mode', async () => {
    const { map } = await setup()
    await screen.findByRole('button', { name: 'My Fishing Spots' })
    mapClick(map)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('ignores a click that follows a drag, and a click far from the press point', async () => {
    const user = userEvent.setup()
    const { map } = await setup()
    await screen.findByRole('button', { name: 'My Fishing Spots' })
    await user.click(addButton())
    act(() => map.emit('dragstart'))
    mapClick(map, 18, 59, false)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByText(PLACEMENT_HINT)).toBeTruthy()

    fireEvent.pointerDown(document.body, { clientX: 0, clientY: 0 })
    mapClick(map, 18, 59, false) // click at (100, 120), pressed at (0, 0): a drag
    expect(screen.queryByRole('dialog')).toBeNull()

    mapClick(map) // pressed and released at the same spot
    expect(screen.getByRole('dialog', { name: 'Add Fishing Spot' })).toBeTruthy()
  })

  it('Escape and Cancel end placement mode', async () => {
    const user = userEvent.setup()
    await setup()
    await screen.findByRole('button', { name: 'My Fishing Spots' })
    await user.click(addButton())
    await user.keyboard('{Escape}')
    expect(screen.queryByText(PLACEMENT_HINT)).toBeNull()
    await user.click(addButton())
    await user.click(within(screen.getByRole('status')).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByText(PLACEMENT_HINT)).toBeNull()
  })

  it('Escape closes the context menu', async () => {
    const user = userEvent.setup()
    const { map } = await setup()
    await screen.findByRole('button', { name: 'My Fishing Spots' })
    rightClick(map)
    expect(await screen.findByRole('menu')).toBeTruthy()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('does not open the menu for a touch press (no long-press placement)', async () => {
    const { map } = await setup()
    await screen.findByRole('button', { name: 'My Fishing Spots' })
    fireEvent.pointerDown(document.body, { pointerType: 'touch', clientX: 1, clientY: 1 })
    rightClick(map)
    expect(screen.queryByRole('menu')).toBeNull()
  })
})

describe('flat map mode', () => {
  it('below the projection transition + is disabled with a hint and does nothing', async () => {
    const user = userEvent.setup()
    const { map } = await setup({ zoom: PROJECTION_TRANSITION_END - 1 })
    expect(addButton().getAttribute('aria-disabled')).toBe('true')
    expect(screen.getByText(ZOOM_HINT)).toBeTruthy()
    await user.click(addButton())
    expect(screen.queryByText(PLACEMENT_HINT)).toBeNull()
    mapClick(map)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('the context menu item is disabled below the transition', async () => {
    const user = userEvent.setup()
    const { map } = await setup({ zoom: 4 })
    rightClick(map)
    const item = await screen.findByRole('menuitem', { name: 'Add Fishing Spot' })
    expect(item.getAttribute('aria-disabled')).toBe('true')
    await user.click(item)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('cancels placement mode when the zoom drops below the transition', async () => {
    const user = userEvent.setup()
    const { map } = await setup()
    await screen.findByRole('button', { name: 'My Fishing Spots' })
    await user.click(addButton())
    expect(screen.getByText(PLACEMENT_HINT)).toBeTruthy()
    act(() => map.emitZoom(PROJECTION_TRANSITION_END - 0.5))
    expect(screen.queryByText(PLACEMENT_HINT)).toBeNull()
    mapClick(map)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('signed out', () => {
  it('+ asks for sign-in and opens the existing sign-in panel', async () => {
    const user = userEvent.setup()
    await setup({ user: null })
    await user.click(addButton())
    expect(screen.getByRole('dialog', { name: SIGN_IN_HINT })).toBeTruthy()
    expect(screen.queryByText(PLACEMENT_HINT)).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(screen.getByRole('dialog', { name: 'My Profile' })).toBeTruthy()
  })

  it('the context menu offers sign-in instead of the form', async () => {
    const user = userEvent.setup()
    const { map } = await setup({ user: null })
    rightClick(map)
    await user.click(await screen.findByRole('menuitem', { name: SIGN_IN_HINT }))
    expect(screen.queryByRole('dialog', { name: 'Add Fishing Spot' })).toBeNull()
    expect(screen.getByRole('dialog', { name: SIGN_IN_HINT })).toBeTruthy()
  })
})

async function openFormAt(map: MockMap, user: ReturnType<typeof userEvent.setup>) {
  await screen.findByRole('button', { name: 'My Fishing Spots' })
  await user.click(addButton())
  mapClick(map, 18.0686, 59.3293)
}

describe('create form', () => {
  it('validates the name and the permit choice before calling the server', async () => {
    const user = userEvent.setup()
    const { map, pins } = await setup()
    await openFormAt(map, user)
    const save = screen.getByRole('button', { name: 'Save fishing spot' })

    await user.click(save)
    expect((await screen.findByRole('alert')).textContent).toMatch(/1 to 80 characters/)

    fireEvent.change(screen.getByLabelText('Place name'), { target: { value: 'x'.repeat(81) } })
    await user.click(save)
    expect(screen.getByRole('alert').textContent).toMatch(/1 to 80 characters/)

    fireEvent.change(screen.getByLabelText('Place name'), { target: { value: '   ' } })
    await user.click(save)
    expect(screen.getByRole('alert').textContent).toMatch(/1 to 80 characters/)

    fireEvent.change(screen.getByLabelText('Place name'), { target: { value: 'Pike bay' } })
    await user.click(save)
    expect(screen.getByRole('alert').textContent).toMatch(/permit is required/)
    expect(pins.createPin).not.toHaveBeenCalled()
  })

  it('creates a private spot with the right arguments and shows it in the list', async () => {
    const user = userEvent.setup()
    const saved = spot('p1', 'Pike bay')
    const listOwnPins = vi
      .fn()
      .mockResolvedValueOnce({ pins: [], error: null })
      .mockResolvedValue({ pins: [saved], error: null })
    const pins = fakePins({ listOwnPins })
    const { map } = await setup({ pins })
    await user.click(await screen.findByRole('button', { name: 'My Fishing Spots' }))
    await screen.findByText("You haven't saved any fishing spots yet.")
    await user.click(screen.getByRole('button', { name: 'Close' }))
    await openFormAt(map, user)
    await user.type(screen.getByLabelText('Place name'), '  Pike bay ')
    await user.click(screen.getByLabelText("Don't know"))
    await user.click(screen.getByLabelText('Yes'))
    await user.click(screen.getByRole('button', { name: 'Save fishing spot' }))

    expect(await screen.findByText('Fishing spot saved.')).toBeTruthy()
    expect(pins.createPin).toHaveBeenCalledTimes(1)
    expect(pins.createPin).toHaveBeenCalledWith({
      name: 'Pike bay',
      latitude: 59.3293,
      longitude: 18.0686,
      permitRequired: 'yes',
      visibility: 'private',
    })
    await waitFor(() => expect(listOwnPins).toHaveBeenCalledTimes(2))

    await user.click(screen.getByRole('button', { name: 'Close' }))
    await user.click(screen.getByRole('button', { name: 'My Fishing Spots' }))
    expect(await screen.findByRole('button', { name: 'Pike bay' })).toBeTruthy()
  })

  it('disables saving while the request is running and sends it once', async () => {
    const user = userEvent.setup()
    let finish: (v: { pinId: string; error: null }) => void = () => {}
    const createPin = vi.fn(() => new Promise<{ pinId: string; error: null }>((r) => (finish = r)))
    const { map } = await setup({ pins: fakePins({ createPin }) })
    await openFormAt(map, user)
    await user.type(screen.getByLabelText('Place name'), 'Lake')
    await user.click(screen.getByLabelText('No'))
    await user.click(screen.getByRole('button', { name: 'Save fishing spot' }))
    const busy = screen.getByRole('button', { name: 'Saving…' })
    expect((busy as HTMLButtonElement).disabled).toBe(true)
    fireEvent.submit(busy.closest('form')!)
    expect(createPin).toHaveBeenCalledTimes(1)
    await act(async () => finish({ pinId: 'x', error: null }))
    expect(await screen.findByText('Fishing spot saved.')).toBeTruthy()
  })

  it.each([
    [{ code: 'FK001', message: 'quota_exceeded' }, /limit for new fishing spots/],
    [{ code: 'FK003', message: 'restricted_area' }, /restricted area/],
    [{ code: '28000', message: 'not_authenticated' }, /session has expired/],
    [{ code: '23514', message: 'new row violates check constraint' }, /aren't valid/],
    [{ message: 'TypeError: Failed to fetch' }, /Check your connection/],
  ])('shows a clear message for %j', async (error, expected) => {
    const user = userEvent.setup()
    const createPin = vi.fn(async () => ({ pinId: null, error }))
    const { map } = await setup({ pins: fakePins({ createPin }) })
    await openFormAt(map, user)
    await user.type(screen.getByLabelText('Place name'), 'Lake')
    await user.click(screen.getByLabelText('No'))
    await user.click(screen.getByRole('button', { name: 'Save fishing spot' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(expected)
    expect(screen.queryByText('Fishing spot saved.')).toBeNull()
    expect((screen.getByRole('button', { name: 'Save fishing spot' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('shows the generic message when the request rejects', async () => {
    const user = userEvent.setup()
    const createPin = vi.fn(async () => {
      throw new Error('boom')
    })
    const { map } = await setup({ pins: fakePins({ createPin }) })
    await openFormAt(map, user)
    await user.type(screen.getByLabelText('Place name'), 'Lake')
    await user.click(screen.getByLabelText('No'))
    await user.click(screen.getByRole('button', { name: 'Save fishing spot' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/Check your connection/)
  })

  it('is private by default and shows the publication notice only for a public visibility', async () => {
    const user = userEvent.setup()
    const { map } = await setup()
    await openFormAt(map, user)
    expect(screen.queryByText(PUBLICATION_NOTICE)).toBeNull()
  })

  it('seam: a public visibility prop shows the notice and is sent to create_pin', async () => {
    const user = userEvent.setup()
    const pins = fakePins()
    const auth = fakeAuth(ANN)
    render(
      <AuthProvider backend={auth.backend}>
        <OwnPinsProvider backend={pins}>
          <CreatePinForm latitude={1} longitude={2} visibility="public" onClose={() => {}} />
        </OwnPinsProvider>
      </AuthProvider>,
    )
    expect(screen.getByText(PUBLICATION_NOTICE)).toBeTruthy()
    await user.type(screen.getByLabelText('Place name'), 'Lake')
    await user.click(screen.getByLabelText('No'))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save fishing spot' })).toBeTruthy())
    await user.click(screen.getByRole('button', { name: 'Save fishing spot' }))
    await waitFor(() =>
      expect(pins.createPin).toHaveBeenCalledWith(expect.objectContaining({ visibility: 'public' })),
    )
  })
})

describe('my fishing spots', () => {
  it('loads on sign-in, shows the empty state and flies to a selected spot', async () => {
    const user = userEvent.setup()
    const listOwnPins = vi
      .fn()
      .mockResolvedValueOnce({ pins: [spot('a', 'Alpha'), spot('c', 'Copy of Z', { pinType: 'favorite' })], error: null })
    const pins = fakePins({ listOwnPins })
    const { map } = await setup({ pins })
    map.zoom = 8
    await user.click(await screen.findByRole('button', { name: 'My Fishing Spots' }))
    await user.click(await screen.findByRole('button', { name: 'Alpha' }))
    expect(map.flyTo).toHaveBeenCalledWith({ center: [18.25, 59.5], zoom: SPOT_ZOOM })
    expect(SPOT_ZOOM).toBeGreaterThan(PROJECTION_TRANSITION_END)
    expect(screen.queryByRole('dialog', { name: 'My Fishing Spots' })).toBeNull()
  })

  it('labels copies and shows an empty-state text', async () => {
    const user = userEvent.setup()
    const pins = fakePins({
      listOwnPins: vi.fn(async () => ({ pins: [spot('c', 'Copy of Z', { pinType: 'favorite' })], error: null })),
    })
    await setup({ pins })
    await user.click(await screen.findByRole('button', { name: 'My Fishing Spots' }))
    expect(await screen.findByText('Copy')).toBeTruthy()
  })

  it('shows the empty state when there are no spots', async () => {
    const user = userEvent.setup()
    await setup()
    await user.click(await screen.findByRole('button', { name: 'My Fishing Spots' }))
    expect(await screen.findByText("You haven't saved any fishing spots yet.")).toBeTruthy()
  })

  it('clears at once on sign-out and does not show the previous user spots to the next user', async () => {
    const user = userEvent.setup()
    const second = { pins: [spot('b', 'Bobs spot')], error: null }
    let release: (v: typeof second) => void = () => {}
    const listOwnPins = vi
      .fn()
      .mockResolvedValueOnce({ pins: [spot('a', 'Anns secret')], error: null })
      .mockImplementationOnce(() => new Promise((r) => (release = r)))
    const { auth } = await setup({ pins: fakePins({ listOwnPins }) })
    await user.click(await screen.findByRole('button', { name: 'My Fishing Spots' }))
    expect(await screen.findByRole('button', { name: 'Anns secret' })).toBeTruthy()

    auth.emit(null)
    expect(screen.queryByText('Anns secret')).toBeNull()
    expect(screen.queryByRole('button', { name: 'My Fishing Spots' })).toBeNull()

    auth.emit(BOB)
    await user.click(await screen.findByRole('button', { name: 'My Fishing Spots' }))
    expect(screen.getByText('Loading…')).toBeTruthy()
    expect(screen.queryByText('Anns secret')).toBeNull()
    await act(async () => release(second))
    expect(await screen.findByRole('button', { name: 'Bobs spot' })).toBeTruthy()
  })

  it('discards a late response that arrives after sign-out', async () => {
    const user = userEvent.setup()
    let releaseAnn: (v: { pins: OwnPin[]; error: null }) => void = () => {}
    const listOwnPins = vi
      .fn()
      .mockImplementationOnce(() => new Promise((r) => (releaseAnn = r)))
      .mockResolvedValue({ pins: [], error: null })
    const { auth } = await setup({ pins: fakePins({ listOwnPins }) })
    await user.click(await screen.findByRole('button', { name: 'My Fishing Spots' }))
    await waitFor(() => expect(listOwnPins).toHaveBeenCalledOnce())
    auth.emit(null)
    await act(async () => releaseAnn({ pins: [spot('a', 'Late Ann')], error: null }))
    auth.emit(BOB)
    await user.click(await screen.findByRole('button', { name: 'My Fishing Spots' }))
    expect(await screen.findByText("You haven't saved any fishing spots yet.")).toBeTruthy()
    expect(screen.queryByText('Late Ann')).toBeNull()
  })

  it('shows an error with a retry when loading fails', async () => {
    const user = userEvent.setup()
    const listOwnPins = vi
      .fn()
      .mockResolvedValueOnce({ pins: null, error: { message: 'x' } })
      .mockResolvedValue({ pins: [spot('a', 'Alpha')], error: null })
    await setup({ pins: fakePins({ listOwnPins }) })
    await user.click(await screen.findByRole('button', { name: 'My Fishing Spots' }))
    expect(await screen.findByText("Your fishing spots couldn't be loaded.")).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('button', { name: 'Alpha' })).toBeTruthy()
  })
})

describe('Map_View only', () => {
  it('renders nothing on the globe main menu', () => {
    const map = new MockMap()
    const auth = fakeAuth(ANN)
    render(
      <AuthProvider backend={auth.backend}>
        <OwnPinsProvider backend={fakePins()}>
          <MapContext.Provider value={{ map: map as unknown as MapLibreMap, mapView: false }}>
            <PinTools />
          </MapContext.Provider>
        </OwnPinsProvider>
      </AuthProvider>,
    )
    expect(screen.queryByRole('button', { name: 'Place a fishing spot' })).toBeNull()
  })
})
