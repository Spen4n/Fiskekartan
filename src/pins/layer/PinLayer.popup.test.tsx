import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Map as MapLibreMap } from 'maplibre-gl'
import AuthProvider from '../../auth/AuthProvider'
import { MapContext } from '../../components/MapContext'
import { FLOTET_V1 } from '../../pin-design/defaults'
import type { AuthBackend, OwnPin, PinPopupBackend, PinsBackend } from '../../supabase/backend'
import { fakeWebGL, resetFakeWebGL } from '../../test/fakeWebGL'
import { MockMap, resetMaplibreMock } from '../../test/maplibreMock'
import OwnPinsProvider from '../OwnPinsProvider'
import PlacementStateProvider from '../placement/PlacementStateProvider'
import PinPopupProvider from '../popup/PinPopupProvider'
import PinLayer from '../../test/OwnPinLayerFixture'

vi.mock('three', async (importOriginal) =>
  (await import('../../test/fakeWebGL')).withFakeWebGL(await importOriginal<object>()),
)

const pin: OwnPin = {
  id: 'a',
  name: 'Alpha',
  latitude: 300,
  longitude: 400,
  permitRequired: 'no',
  visibility: 'private',
  pinType: 'normal',
  createdAt: '2026-01-01T00:00:00Z',
}

function press(pointerType: 'mouse' | 'touch', map: MockMap, x: number, y: number) {
  fireEvent.pointerDown(document.body, { pointerType, clientX: x, clientY: y })
  act(() =>
    map.emit('click', {
      lngLat: { lng: 18, lat: 59 },
      point: { x, y },
      originalEvent: { clientX: x, clientY: y, preventDefault: vi.fn() },
    }),
  )
}

async function setup() {
  const map = new MockMap()
  map.zoom = 12
  const auth: AuthBackend = {
    getSession: vi.fn(async () => ({ id: 'ann', email: 'ann@example.test' })),
    onAuthStateChange: vi.fn(() => () => {}),
    signUp: vi.fn(),
    signIn: vi.fn(),
    signOut: vi.fn(),
    loadOwnUsername: vi.fn(async () => 'Ann'),
  }
  const pins: PinsBackend = {
    createPin: vi.fn(),
    listOwnPins: vi.fn(async () => ({ pins: [pin], error: null })),
    setPinVisibility: vi.fn(async () => ({ error: null })),
  }
  const popup: PinPopupBackend = {
    getPinDetails: vi.fn(async () => ({
      pin: {
        updatedAt: '2026-11-26T10:00:00.123456Z',
        id: 'a',
        name: 'Alpha',
        description: null,
        permitRequired: 'no' as const,
        permitInfo: null,
        visibility: 'private' as const,
        pinType: 'normal' as const,
      },
      error: null,
    })),
    getPinOwnerInfo: vi.fn(async () => ({ info: { ownerUsername: 'Ann', design: FLOTET_V1, isOwn: true }, error: null })),
    getPrivateNote: vi.fn(async () => ({ note: null, error: null })),
    deletePin: vi.fn(async () => ({ error: null })),
    savePinEdit: vi.fn(async () => ({ imageIds: [], error: null })),
    listEditPhotos: vi.fn(async () => ({ slots: [], error: null })),
  }
  render(
    <AuthProvider backend={auth}>
      <OwnPinsProvider backend={pins}>
        <PinPopupProvider backend={popup}>
          <PlacementStateProvider>
            <MapContext.Provider value={{ map: map as unknown as MapLibreMap, mapView: true }}>
              <PinLayer />
            </MapContext.Provider>
          </PlacementStateProvider>
        </PinPopupProvider>
      </OwnPinsProvider>
    </AuthProvider>,
  )
  await waitFor(() => expect(map.on.mock.calls.some((c) => c[0] === 'click')).toBe(true))
  await waitFor(() => expect(fakeWebGL.instances).toHaveLength(1))
  return { map }
}

const preview = () => screen.queryByRole('dialog', { name: 'Fishing spot' })
const popup = () => document.querySelector('[data-pin-popup]')

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  resetMaplibreMock()
  resetFakeWebGL()
})
afterEach(() => {
  resetMaplibreMock()
  resetFakeWebGL()
  vi.restoreAllMocks()
})

describe('opening the pin popup from the map', () => {
  it('desktop: hover shows the small preview, leaving hides it, a click opens the full popup', async () => {
    const { map } = await setup()
    act(() => map.emit('mousemove', { point: { x: 400, y: 290 } }))
    await waitFor(() => expect(preview()).not.toBeNull())
    expect(preview()!.className).toContain('pin-info--hover')
    expect(screen.queryByRole('button', { name: 'Open' })).toBeNull()
    expect(popup()).toBeNull()
    act(() => map.emit('mousemove', { point: { x: 10, y: 10 } }))
    await waitFor(() => expect(preview()).toBeNull())

    press('mouse', map, 400, 290)
    await waitFor(() => expect(popup()).not.toBeNull())
    expect(preview()).toBeNull()
  })

  it('touch: first tap shows the preview, tapping its Open button opens the popup, outside tap closes the preview', async () => {
    const { map } = await setup()
    press('touch', map, 400, 290)
    expect(preview()).not.toBeNull()
    expect(popup()).toBeNull()
    press('touch', map, 100, 500)
    expect(preview()).toBeNull()

    press('touch', map, 400, 290)
    fireEvent.click(screen.getByRole('button', { name: 'Open' }))
    await waitFor(() => expect(popup()).not.toBeNull())
    expect(preview()).toBeNull()
  })

  it('touch: tapping the card (not a button) or the same pin again opens the popup', async () => {
    const { map } = await setup()
    press('touch', map, 400, 290)
    fireEvent.click(screen.getByRole('heading', { name: 'Alpha' }))
    await waitFor(() => expect(popup()).not.toBeNull())
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(popup()).toBeNull())
    press('touch', map, 400, 290)
    press('touch', map, 400, 290)
    await waitFor(() => expect(popup()).not.toBeNull())
  })

  it('the X closes the popup', async () => {
    const { map } = await setup()
    press('mouse', map, 400, 290)
    await waitFor(() => expect(popup()).not.toBeNull())
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(popup()).toBeNull()
  })
})
