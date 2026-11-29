import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Map as MapLibreMap } from 'maplibre-gl'
import AuthProvider from '../../auth/AuthProvider'
import { MapContext } from '../../components/MapContext'
import { SpeciesContext } from '../../species/SpeciesContext'
import { fakeSpeciesBackend, PERCH, PIKE } from '../../species/testing'
import type { AuthBackend, OwnPin, PinsBackend } from '../../supabase/backend'
import { fakeWebGL, resetFakeWebGL } from '../../test/fakeWebGL'
import { MockMap, resetMaplibreMock } from '../../test/maplibreMock'
import OwnPinsProvider from '../OwnPinsProvider'
import PlacementStateProvider from '../placement/PlacementStateProvider'
import PinLayer from '../../test/OwnPinLayerFixture'

vi.mock('three', async (importOriginal) =>
  (await import('../../test/fakeWebGL')).withFakeWebGL(await importOriginal<object>()),
)

const ANN = { id: 'ann', email: 'ann@example.test' }

const pin = (id: string, name: string, x: number, y: number): OwnPin => ({
  id,
  name,
  latitude: y,
  longitude: x,
  permitRequired: 'no',
  visibility: 'private',
  pinType: 'normal',
  createdAt: '2026-01-01T00:00:00Z',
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

async function setup(listPinSpecies: ReturnType<typeof fakeSpeciesBackend>['listPinSpecies']) {
  const map = new MockMap()
  map.zoom = 12
  const auth: AuthBackend = {
    getSession: vi.fn(async () => ANN),
    onAuthStateChange: vi.fn(() => () => {}),
    signUp: vi.fn(),
    signIn: vi.fn(),
    signOut: vi.fn(),
    loadOwnUsername: vi.fn(async () => 'Ann_Angler'),
  }
  const pins: PinsBackend = {
    createPin: vi.fn(),
    setPinVisibility: vi.fn(async () => ({ error: null })),
    listOwnPins: vi.fn(async () => ({ pins: [pin('a', 'Alpha', 400, 300), pin('b', 'Beta', 200, 200)], error: null })),
  }
  const species = fakeSpeciesBackend({ listPinSpecies })
  render(
    <AuthProvider backend={auth}>
      <OwnPinsProvider backend={pins}>
        <SpeciesContext.Provider value={species}>
          <PlacementStateProvider>
            <MapContext.Provider value={{ map: map as unknown as MapLibreMap, mapView: true }}>
              <PinLayer />
            </MapContext.Provider>
          </PlacementStateProvider>
        </SpeciesContext.Provider>
      </OwnPinsProvider>
    </AuthProvider>,
  )
  await waitFor(() => expect(fakeWebGL.instances).toHaveLength(1))
  await waitFor(() => expect(map.on.mock.calls.some((c) => c[0] === 'click')).toBe(true))
  return { map, species }
}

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

describe('pin info card species', () => {
  it('shows the pin species in order and opens the matching detail in the Fish Compendium', async () => {
    const user = userEvent.setup()
    const listPinSpecies = vi.fn(async () => ({ species: [PIKE, PERCH], error: null }))
    const { map } = await setup(listPinSpecies)
    click(map, 400, 290)
    const row = await screen.findByRole('list', { name: 'Fish species' })
    expect(listPinSpecies).toHaveBeenCalledWith('a')
    expect(within(row).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      'Northern pike',
      'European perch',
    ])
    await user.click(within(row).getByRole('button', { name: 'European perch' }))
    const panel = await screen.findByRole('dialog', { name: 'Fish Compendium' })
    expect(await within(panel).findByRole('heading', { name: 'European perch' })).toBeTruthy()
    expect(within(panel).getByText('Swedish name: Abborre')).toBeTruthy()
  })

  it('shows no species row when the pin has none', async () => {
    const { map } = await setup(vi.fn(async () => ({ species: [], error: null })))
    click(map, 400, 290)
    expect(screen.getByRole('dialog', { name: 'Fishing spot' })).toBeTruthy()
    await act(async () => {})
    expect(screen.queryByRole('list', { name: 'Fish species' })).toBeNull()
  })

  it('ignores the answer for a pin whose card is no longer open', async () => {
    let answerA: (v: { species: typeof PIKE[]; error: null }) => void = () => {}
    const listPinSpecies = vi.fn((pinId: string) =>
      pinId === 'a'
        ? new Promise<{ species: typeof PIKE[]; error: null }>((r) => (answerA = r))
        : Promise.resolve({ species: [PERCH], error: null }),
    )
    const { map } = await setup(listPinSpecies as never)
    click(map, 400, 290)
    click(map, 200, 190)
    await screen.findByRole('button', { name: 'European perch' })
    await act(async () => answerA({ species: [PIKE], error: null }))
    expect(screen.queryByRole('button', { name: 'Northern pike' })).toBeNull()
    expect(screen.getByRole('button', { name: 'European perch' })).toBeTruthy()
  })
})
