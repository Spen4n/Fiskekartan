import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Map as MapLibreMap } from 'maplibre-gl'
import AuthProvider from '../../auth/AuthProvider'
import { MapContext } from '../../components/MapContext'
import type { AuthBackend, OwnPin, PinImagesBackend, PinsBackend } from '../../supabase/backend'
import { fakeWebGL, resetFakeWebGL } from '../../test/fakeWebGL'
import { MockMap, resetMaplibreMock } from '../../test/maplibreMock'
import { PUBLICATION_NOTICE } from '../forms/publicationNotice'
import { PinImagesContext } from '../gallery/PinImagesContext'
import OwnPinsProvider from '../OwnPinsProvider'
import PlacementStateProvider from '../placement/PlacementStateProvider'
import PinLayer from '../../test/OwnPinLayerFixture'

vi.mock('three', async (importOriginal) =>
  (await import('../../test/fakeWebGL')).withFakeWebGL(await importOriginal<object>()),
)

const ANN = { id: 'ann', email: 'ann@example.test' }

const pin = (over: Partial<OwnPin> = {}): OwnPin => ({
  id: 'a',
  name: 'Alpha',
  latitude: 300,
  longitude: 400,
  permitRequired: 'no',
  visibility: 'private',
  pinType: 'normal',
  createdAt: '2026-01-01T00:00:00Z',
  ...over,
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

async function setup(options: { images?: Partial<PinImagesBackend>; pinOver?: Partial<OwnPin>; pins?: Partial<PinsBackend> } = {}) {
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
  const pinsBackend: PinsBackend = {
    createPin: vi.fn(),
    listOwnPins: vi.fn(async () => ({ pins: [pin(options.pinOver)], error: null })),
    setPinVisibility: vi.fn(async () => ({ error: null })),
    ...options.pins,
  }
  const images: PinImagesBackend = {
    requestUpload: vi.fn(),
    uploadRaw: vi.fn(),
    processUpload: vi.fn(),
    listPinImages: vi.fn(async () => ({ slots: [], error: null })),
    getImageUrls: vi.fn(async () => ({ urls: {}, error: null })),
    ...options.images,
  }
  render(
    <AuthProvider backend={auth}>
      <OwnPinsProvider backend={pinsBackend}>
        <PinImagesContext.Provider value={images}>
          <PlacementStateProvider>
            <MapContext.Provider value={{ map: map as unknown as MapLibreMap, mapView: true }}>
              <PinLayer />
            </MapContext.Provider>
          </PlacementStateProvider>
        </PinImagesContext.Provider>
      </OwnPinsProvider>
    </AuthProvider>,
  )
  await waitFor(() => expect(fakeWebGL.instances).toHaveLength(1))
  await waitFor(() => expect(map.on.mock.calls.some((c) => c[0] === 'click')).toBe(true))
  return { map, pinsBackend, images }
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

describe('pin info card photos', () => {
  it('requests one batch of signed URLs for the active images and shows Processing… for reserved slots', async () => {
    const getImageUrls = vi.fn(async () => ({ urls: { i1: 'https://x/1', i2: 'https://x/2' }, error: null }))
    const listPinImages = vi.fn(async () => ({
      slots: [
        { imageId: 'i1', sortOrder: 0, state: 'active' as const },
        { imageId: 'i3', sortOrder: 1, state: 'reserved' as const },
        { imageId: 'i2', sortOrder: 2, state: 'active' as const },
      ],
      error: null,
    }))
    const { map } = await setup({ images: { getImageUrls, listPinImages } })
    click(map, 400, 290)
    const row = await screen.findByRole('list', { name: 'Photos' })
    expect(listPinImages).toHaveBeenCalledWith('a')
    expect(getImageUrls).toHaveBeenCalledTimes(1)
    expect(getImageUrls).toHaveBeenCalledWith(['i1', 'i2'])
    expect(within(row).getAllByRole('listitem')).toHaveLength(3)
    expect(within(row).getByText('Processing…')).toBeTruthy()
    expect(within(row).getAllByRole('button')).toHaveLength(2)
  })

  it('opens a photo larger and closes it with Escape without closing the card', async () => {
    const user = userEvent.setup()
    const { map } = await setup({
      images: {
        listPinImages: vi.fn(async () => ({ slots: [{ imageId: 'i1', sortOrder: 0, state: 'active' as const }], error: null })),
        getImageUrls: vi.fn(async () => ({ urls: { i1: 'https://x/1' }, error: null })),
      },
    })
    click(map, 400, 290)
    await user.click(await screen.findByRole('button', { name: 'Open photo 1' }))
    const viewer = screen.getByRole('dialog', { name: 'Photo' })
    expect(within(viewer).getByRole('img').getAttribute('src')).toBe('https://x/1')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Photo' })).toBeNull()
    expect(screen.getByRole('dialog', { name: 'Fishing spot' })).toBeTruthy()
  })

  it('shows no photo row when the pin has no photos', async () => {
    const { map, images } = await setup()
    click(map, 400, 290)
    await screen.findByRole('dialog', { name: 'Fishing spot' })
    await waitFor(() => expect(images.listPinImages).toHaveBeenCalled())
    expect(screen.queryByRole('list', { name: 'Photos' })).toBeNull()
    expect(images.getImageUrls).not.toHaveBeenCalled()
  })
})

describe('pin info card visibility', () => {
  it('confirms with the publication notice before making a private pin public, then reloads', async () => {
    const user = userEvent.setup()
    const { map, pinsBackend } = await setup()
    click(map, 400, 290)
    await user.click(await screen.findByRole('button', { name: 'Make public' }))
    expect(screen.getByText(PUBLICATION_NOTICE)).toBeTruthy()
    expect(pinsBackend.setPinVisibility).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Yes, make public' }))
    await waitFor(() => expect(pinsBackend.setPinVisibility).toHaveBeenCalledWith('a', 'public'))
    await waitFor(() => expect(pinsBackend.listOwnPins).toHaveBeenCalledTimes(2))
  })

  it('makes a public pin private at once, without a confirm step', async () => {
    const user = userEvent.setup()
    const { map, pinsBackend } = await setup({ pinOver: { visibility: 'public' } })
    click(map, 400, 290)
    await user.click(await screen.findByRole('button', { name: 'Make private' }))
    await waitFor(() => expect(pinsBackend.setPinVisibility).toHaveBeenCalledWith('a', 'private'))
  })

  it('shows the restricted-area message and does not reload when the server refuses', async () => {
    const user = userEvent.setup()
    const setPinVisibility = vi.fn(async () => ({ error: { code: 'FK003', message: 'restricted_area' } }))
    const { map, pinsBackend } = await setup({ pins: { setPinVisibility } })
    click(map, 400, 290)
    await user.click(await screen.findByRole('button', { name: 'Make public' }))
    await user.click(screen.getByRole('button', { name: 'Yes, make public' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/restricted area/)
    expect(pinsBackend.listOwnPins).toHaveBeenCalledTimes(1)
  })

  it('offers no visibility button for a favourite copy', async () => {
    const { map } = await setup({ pinOver: { pinType: 'favorite' } })
    click(map, 400, 290)
    await screen.findByRole('dialog', { name: 'Fishing spot' })
    expect(screen.queryByRole('button', { name: /Make (public|private)/ })).toBeNull()
  })
})
