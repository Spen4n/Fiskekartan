import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Map as MapLibreMap } from 'maplibre-gl'
import AuthProvider from '../../auth/AuthProvider'
import { MapContext } from '../../components/MapContext'
import { PROJECTION_TRANSITION_END } from '../../config/mapConstants'
import MapNavigationProvider, { MapNavigationBridge } from '../../map/MapNavigationProvider'
import { FLOTET_V1 } from '../../pin-design/defaults'
import ProfileNavigationProvider from '../../profile/ProfileNavigationProvider'
import { useProfileNavigation } from '../../profile/ProfileNavigationContext'
import { SpeciesContext } from '../../species/SpeciesContext'
import { fakeSpeciesBackend } from '../../species/testing'
import type { AuthBackend, PinDetails, PinImagesBackend, PinOwnerInfo, PinPopupBackend, PinsBackend } from '../../supabase/backend'
import { fakeWebGL, resetFakeWebGL } from '../../test/fakeWebGL'
import { MockMap } from '../../test/maplibreMock'
import { PinImagesContext } from '../gallery/PinImagesContext'
import OwnPinsProvider from '../OwnPinsProvider'
import { usePinPopup } from './PinPopupContext'
import PinPopupProvider from './PinPopupProvider'

vi.mock('three', async (importOriginal) =>
  (await import('../../test/fakeWebGL')).withFakeWebGL(await importOriginal<object>()),
)
void fakeWebGL

const details = (over: Partial<PinDetails> = {}): PinDetails => ({
  updatedAt: '2026-11-26T10:00:00.123456Z',
  id: 'p1',
  name: 'Storsjöviken',
  description: null,
  permitRequired: 'no',
  permitInfo: null,
  visibility: 'public',
  pinType: 'normal',
  latitude: 59.5,
  longitude: 18.25,
  ...over,
})
const info = (over: Partial<PinOwnerInfo> = {}): PinOwnerInfo => ({
  ownerUsername: 'FiskareJohan',
  design: FLOTET_V1,
  isOwn: false,
  ownerId: 'johan-id',
  favoriteCount: 4,
  ...over,
})

function Probe() {
  const { openPinPopup, openPinId } = usePinPopup()
  const { target } = useProfileNavigation()
  return (
    <>
      <button onClick={() => openPinPopup('p1')}>open-popup</button>
      <output data-testid="open">{String(openPinId)}</output>
      <output data-testid="profile">{JSON.stringify(target)}</output>
    </>
  )
}

function setup(opts: { details?: PinDetails; info?: PinOwnerInfo | null; withProfileView?: boolean; withMap?: boolean } = {}) {
  const auth: AuthBackend = {
    getSession: vi.fn(async () => ({ id: 'ann', email: 'a@example.test' })),
    onAuthStateChange: vi.fn(() => () => {}),
    signUp: vi.fn(),
    signIn: vi.fn(),
    signOut: vi.fn(),
    loadOwnUsername: vi.fn(async () => 'Ann'),
  }
  const pins: PinsBackend = { createPin: vi.fn(), listOwnPins: vi.fn(async () => ({ pins: [], error: null })), setPinVisibility: vi.fn() }
  const popup: PinPopupBackend = {
    getPinDetails: vi.fn(async () => ({ pin: opts.details ?? details(), error: null })),
    getPinOwnerInfo: vi.fn(async () => ({ info: opts.info === undefined ? info() : opts.info, error: null })),
    getPrivateNote: vi.fn(async () => ({ note: null, error: null })),
    deletePin: vi.fn(),
    savePinEdit: vi.fn(async () => ({ imageIds: [], error: null })),
    listEditPhotos: vi.fn(async () => ({ slots: [], error: null })),
  }
  const images: PinImagesBackend = {
    requestUpload: vi.fn(),
    uploadRaw: vi.fn(),
    processUpload: vi.fn(),
    listPinImages: vi.fn(async () => ({ slots: [], error: null })),
    getImageUrls: vi.fn(async () => ({ urls: {}, error: null })),
  }
  const map = new MockMap()
  map.zoom = 2
  const view = opts.withProfileView ? () => <div /> : undefined
  render(
    <AuthProvider backend={auth}>
      <OwnPinsProvider backend={pins}>
        <SpeciesContext.Provider value={fakeSpeciesBackend({})}>
          <PinImagesContext.Provider value={images}>
            <ProfileNavigationProvider renderView={view}>
              <MapNavigationProvider>
                <MapContext.Provider value={{ map: opts.withMap === false ? null : (map as unknown as MapLibreMap), mapView: false }}>
                  <MapNavigationBridge />
                </MapContext.Provider>
                <PinPopupProvider backend={popup}>
                  <Probe />
                </PinPopupProvider>
              </MapNavigationProvider>
            </ProfileNavigationProvider>
          </PinImagesContext.Provider>
        </SpeciesContext.Provider>
      </OwnPinsProvider>
    </AuthProvider>,
  )
  return { map }
}

async function open() {
  fireEvent.click(await screen.findByText('open-popup'))
  await screen.findByRole('dialog')
  await screen.findByText(/Created by/)
}

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  resetFakeWebGL()
})
afterEach(() => {
  resetFakeWebGL()
  vi.restoreAllMocks()
})

describe('favourite count in the popup', () => {
  it('shows the count for a public Normal_Pin, also 0', async () => {
    setup()
    await open()
    expect(await screen.findByLabelText('4 favourites')).toBeTruthy()
  })

  it('shows 0', async () => {
    setup({ info: info({ favoriteCount: 0 }) })
    await open()
    expect(await screen.findByLabelText('0 favourites')).toBeTruthy()
  })

  it('is hidden for private pins', async () => {
    setup({ details: details({ visibility: 'private' }), info: info({ isOwn: true, favoriteCount: 3 }) })
    await open()
    expect(screen.queryByLabelText(/favourites/)).toBeNull()
  })

  it('is hidden for Favorite_Copies', async () => {
    setup({
      details: details({ visibility: 'private', pinType: 'favorite' }),
      info: info({ isOwn: true, ownerUsername: 'Someone', favoriteCount: null }),
    })
    await open()
    expect(screen.queryByLabelText(/favourites/)).toBeNull()
  })
})

describe('creator link', () => {
  it('is plain text while no profile view is registered', async () => {
    setup()
    await open()
    expect(screen.queryByRole('button', { name: 'FiskareJohan' })).toBeNull()
    expect(screen.getByText('FiskareJohan').tagName).toBe('STRONG')
  })

  it('is a link when the owner id is known and the view is available; it opens the profile by id', async () => {
    setup({ withProfileView: true })
    await open()
    fireEvent.click(await screen.findByRole('button', { name: 'FiskareJohan' }))
    expect(JSON.parse(screen.getByTestId('profile').textContent ?? '')).toEqual({ userId: 'johan-id', username: 'FiskareJohan' })
    expect(screen.getByTestId('open').textContent).toBe('null')
  })

  it('stays plain text when the owner id is unknown', async () => {
    setup({ withProfileView: true, info: info({ ownerId: null }) })
    await open()
    expect(screen.queryByRole('button', { name: 'FiskareJohan' })).toBeNull()
  })
})

describe('View on Map', () => {
  it('flies to the spot at no less than the spot zoom and closes the popup', async () => {
    const { map } = setup()
    await open()
    fireEvent.click(await screen.findByRole('button', { name: 'View on Map' }))
    expect(map.flyTo).toHaveBeenCalledWith({ center: [18.25, 59.5], zoom: PROJECTION_TRANSITION_END + 5 })
    await waitFor(() => expect(screen.getByTestId('open').textContent).toBe('null'))
  })

  it('never zooms out', async () => {
    const { map } = setup()
    map.zoom = 16
    await open()
    fireEvent.click(await screen.findByRole('button', { name: 'View on Map' }))
    expect(map.flyTo).toHaveBeenCalledWith({ center: [18.25, 59.5], zoom: 16 })
  })

  it('is not rendered without a map', async () => {
    setup({ withMap: false })
    await open()
    expect(screen.queryByRole('button', { name: 'View on Map' })).toBeNull()
  })
})
