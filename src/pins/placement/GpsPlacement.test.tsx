import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Marker, type Map as MapLibreMap } from 'maplibre-gl'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AuthContext } from '../../auth/AuthContext'
import { MapContext } from '../../components/MapContext'
import { PinSettingsContext } from '../usePinVisibilityPreference'
import type { PinsBackend, PinSettingsBackend } from '../../supabase/backend'
import { MockMap } from '../../test/maplibreMock'
import OwnPinsProvider from '../OwnPinsProvider'
import PinTools from '../PinTools'
import { RESTRICTED_AREA_MESSAGE } from '../api'
import { locationMessages } from './deviceLocation'

const originalLocation = Object.getOwnPropertyDescriptor(navigator, 'geolocation')
const getCurrentPosition = vi.fn<Geolocation['getCurrentPosition']>()
const watchPosition = vi.fn()
let markers: Marker[]

function installLocation(value: unknown) {
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value })
}

beforeEach(() => {
  vi.stubGlobal('isSecureContext', true)
  getCurrentPosition.mockReset()
  watchPosition.mockReset()
  installLocation({ getCurrentPosition, watchPosition })
  markers = []
  // Use MapLibre's actual marker, coordinates and drag events. Only attaching it
  // to a WebGL map is replaced in jsdom.
  vi.spyOn(Marker.prototype, 'addTo').mockImplementation(function (this: Marker, map) {
    map.getContainer().appendChild(this.getElement())
    markers.push(this)
    return this
  })
})
afterEach(() => {
  expect(watchPosition).not.toHaveBeenCalled()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  if (originalLocation) Object.defineProperty(navigator, 'geolocation', originalLocation)
  else Reflect.deleteProperty(navigator, 'geolocation')
})

function setup(initialUser: string | null = 'angler', settings: PinSettingsBackend | null = null) {
  const map = new MockMap()
  map.zoom = 10
  const createPin = vi.fn<PinsBackend['createPin']>(async () => ({ pinId: 'saved', error: null }))
  const pins: PinsBackend = { createPin, listOwnPins: vi.fn(), setPinVisibility: vi.fn() }
  function tree(userId: string | null, mapView: boolean) {
    return <AuthContext.Provider value={{ status: userId ? 'signed-in' : 'signed-out', userId, email: null,
      username: null, configured: true, signIn: vi.fn(), signOut: vi.fn(), signUp: vi.fn() }}>
      <OwnPinsProvider backend={pins}><PinSettingsContext.Provider value={settings}>
        <MapContext.Provider value={{ map: map as unknown as MapLibreMap, mapView }}><PinTools /></MapContext.Provider>
      </PinSettingsContext.Provider></OwnPinsProvider>
    </AuthContext.Provider>
  }
  const view = render(tree(initialUser, true))
  function tap(longitude: number, latitude: number) {
    fireEvent.pointerDown(document.body, { clientX: 70, clientY: 80, pointerType: 'touch' })
    act(() => map.emit('click', { lngLat: { lng: longitude, lat: latitude }, point: { x: 70, y: 80 },
      originalEvent: { clientX: 70, clientY: 80 } }))
  }
  return { map, createPin, tap, unmount: view.unmount,
    switchView: (userId: string | null, mapView = true) => view.rerender(tree(userId, mapView)) }
}

const button = (name: string) => screen.getByRole('button', { name })
const click = (name: string) => fireEvent.click(button(name))
function startGPS() {
  click('Place a fishing spot')
  click('Use My Location')
}
function fix(latitude = -30.1234567, longitude = 141.7654321, accuracy = 260.4, index = 0) {
  const [success] = getCurrentPosition.mock.calls[index]
  const coords = { latitude, longitude, accuracy, altitude: 100, altitudeAccuracy: 4, heading: 20, speed: 3 }
  act(() => success({ coords, timestamp: 123 } as GeolocationPosition))
}
function fail(code: number, index = 0) {
  const [, failure] = getCurrentPosition.mock.calls[index]
  act(() => failure?.({ code, message: 'Internal device detail' } as GeolocationPositionError))
}
function nameSpot() {
  fireEvent.change(screen.getByLabelText('Place name'), { target: { value: 'Test inlet' } })
  fireEvent.click(screen.getByLabelText('No'))
}

it('never asks when visiting the map, signing in, opening placement or completing manual placement', () => {
  const { switchView, tap, createPin } = setup(null)
  click('Place a fishing spot')
  expect(screen.queryByRole('button', { name: 'Use My Location' })).toBeNull()
  switchView('angler')
  click('Place a fishing spot')
  expect(button('Use My Location')).toBeTruthy()
  tap(14, 55)
  expect(screen.getByTestId('pin-position').textContent).toContain('55.00000° N')
  click('Cancel')
  expect(getCurrentPosition).not.toHaveBeenCalled()
  expect(createPin).not.toHaveBeenCalled()
})

it('requests once on demand, centres the camera, shows an unsaved pin and sends only the selected position on Save', async () => {
  const { map, createPin } = setup()
  startGPS()
  click('Use My Location')
  expect(getCurrentPosition).toHaveBeenCalledTimes(1)
  expect(getCurrentPosition.mock.calls[0][2]).toEqual({ enableHighAccuracy: true, maximumAge: 0, timeout: 15000 })
  fix()
  expect(map.jumpTo).toHaveBeenCalledExactlyOnceWith({ center: [141.7654321, -30.1234567], zoom: 12 })
  expect(markers[0].getLngLat().toArray()).toEqual([141.7654321, -30.1234567])
  expect(markers[0].isDraggable()).toBe(true)
  expect(screen.getByText(/about 261 m/)).toBeTruthy()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(createPin).not.toHaveBeenCalled()
  click('Continue to details')
  expect(map.container.querySelector('.pin-draft-marker')).toBeNull()
  expect((screen.getByRole('radio', { name: 'Private' }) as HTMLInputElement).checked).toBe(true)
  expect(screen.queryByText(/including guests.*exact coordinates/)).toBeNull()
  expect(createPin).not.toHaveBeenCalled()
  nameSpot()
  click('Save fishing spot')
  await screen.findByText('Fishing spot saved.')
  expect(createPin).toHaveBeenCalledExactlyOnceWith({ name: 'Test inlet', latitude: -30.1234567,
    longitude: 141.7654321, visibility: 'private', permitRequired: 'no' })
  expect(screen.queryByRole('button', { name: 'Adjust on map' })).toBeNull()
})

it('adjusts by tap and marker drag, preserves the filled form, and saves the last point with public disclosure', async () => {
  const { tap, createPin } = setup()
  startGPS()
  fix()
  tap(-72.1, 32.2)
  expect(screen.queryByText(/Estimated device accuracy/)).toBeNull()
  click('Continue to details')
  nameSpot()
  fireEvent.click(screen.getByLabelText('Public'))
  expect(screen.getByText(/including guests.*exact coordinates/)).toBeTruthy()
  click('Adjust on map')
  const marker = markers.at(-1)!
  act(() => {
    marker.fire('dragstart')
    marker.setLngLat([380.125, -40.25]).fire('dragend')
  })
  expect(markers.at(-1)!.getLngLat().toArray()).toEqual([20.125, -40.25])
  expect(markers.at(-1)).toBe(marker)
  click('Continue to details')
  expect((screen.getByLabelText('Place name') as HTMLInputElement).value).toBe('Test inlet')
  expect(screen.getByTestId('pin-position').textContent).toBe('40.25000° S, 20.12500° E')
  click('Save fishing spot')
  await screen.findByText('Fishing spot saved.')
  expect(createPin).toHaveBeenCalledExactlyOnceWith({ name: 'Test inlet', latitude: -40.25,
    longitude: 20.125, visibility: 'public', permitRequired: 'no' })
})

it('keeps the selected spot after a restricted-area rejection and saves privately only after another explicit Save', async () => {
  const { createPin } = setup()
  createPin.mockResolvedValueOnce({ pinId: null, error: { code: 'FK003', message: 'restricted_area' } })
  startGPS()
  fix()
  click('Continue to details')
  nameSpot()
  fireEvent.click(screen.getByLabelText('Public'))
  click('Save fishing spot')
  expect(await screen.findByText(RESTRICTED_AREA_MESSAGE)).toBeTruthy()
  expect(screen.queryByText('Fishing spot saved.')).toBeNull()
  fireEvent.click(screen.getByRole('radio', { name: 'Private' }))
  expect(createPin).toHaveBeenCalledTimes(1)
  click('Save fishing spot')
  await screen.findByText('Fishing spot saved.')
  expect(createPin.mock.calls.map(([input]) => [input.latitude, input.longitude, input.visibility])).toEqual([
    [-30.1234567, 141.7654321, 'public'], [-30.1234567, 141.7654321, 'private'],
  ])
  expect(getCurrentPosition).toHaveBeenCalledTimes(1)
})

it('shows unknown accuracy when needed and discards the reviewed device position on cancellation', () => {
  const { map, createPin } = setup()
  startGPS()
  fix(0, 0, NaN)
  expect(screen.getByText('Device accuracy is unknown.')).toBeTruthy()
  click('Cancel creation')
  expect(map.container.querySelector('.pin-draft-marker')).toBeNull()
  expect(screen.queryByText(/Draft position/)).toBeNull()
  expect(createPin).not.toHaveBeenCalled()
  click('Place a fishing spot')
  expect(screen.queryByRole('button', { name: 'Continue to details' })).toBeNull()
  expect(getCurrentPosition).toHaveBeenCalledTimes(1)
})

it('can cancel a filled form after a GPS fix without saving or retaining the draft', () => {
  const { createPin, tap } = setup()
  startGPS()
  fix()
  click('Continue to details')
  nameSpot()
  click('Cancel')
  expect(createPin).not.toHaveBeenCalled()
  click('Place a fishing spot')
  tap(3, 2)
  expect((screen.getByLabelText('Place name') as HTMLInputElement).value).toBe('')
  expect(screen.getByTestId('pin-position').textContent).toBe('2.00000° N, 3.00000° E')
  expect(getCurrentPosition).toHaveBeenCalledTimes(1)
})

it.each([[1, 'denied'], [2, 'unavailable'], [3, 'timeout']] as const)(
  'explains device error %s and can save manually without a repeat request', async (code, reason) => {
    const { map, tap, createPin } = setup()
    startGPS()
    fail(code)
    expect(screen.getByText(locationMessages[reason])).toBeTruthy()
    expect(screen.queryByText('Internal device detail')).toBeNull()
    if (reason === 'denied') {
      expect((button('Use My Location') as HTMLButtonElement).disabled).toBe(true)
      click('Use My Location')
    }
    tap(15, 56)
    expect(screen.getByTestId('pin-position').textContent).toBe('56.00000° N, 15.00000° E')
    expect(map.jumpTo).not.toHaveBeenCalled()
    expect(createPin).not.toHaveBeenCalled()
    nameSpot()
    click('Save fishing spot')
    await screen.findByText('Fishing spot saved.')
    expect(createPin).toHaveBeenCalledExactlyOnceWith({ name: 'Test inlet', latitude: 56,
      longitude: 15, visibility: 'private', permitRequired: 'no' })
    expect(getCurrentPosition).toHaveBeenCalledTimes(1)
  },
)

it.each(['unsupported', 'insecure', 'denied'] as const)('handles a browser with location %s', reason => {
  const { tap } = setup()
  if (reason === 'unsupported') installLocation(undefined)
  if (reason === 'insecure') vi.stubGlobal('isSecureContext', false)
  if (reason === 'denied') Object.defineProperty(navigator, 'geolocation', { configurable: true,
    get() { throw new DOMException('Blocked by the embedding site', 'SecurityError') } })
  startGPS()
  expect(screen.getByText(locationMessages[reason])).toBeTruthy()
  expect(getCurrentPosition).not.toHaveBeenCalled()
  tap(1, 2)
  expect(screen.getByRole('dialog', { name: 'Add Fishing Spot' })).toBeTruthy()
})

it.each([[NaN, 1, 'unavailable'], [1, 181, 'unavailable'], [91, 1, 'unavailable'], [88, 0, 'outside']] as const)(
  'rejects an unplaceable device position (%s, %s) without quietly clamping it', (lat, lng, reason) => {
    const { map, createPin } = setup()
    startGPS()
    fix(lat, lng)
    expect(screen.getByText(locationMessages[reason])).toBeTruthy()
    expect(markers).toHaveLength(0)
    expect(map.jumpTo).not.toHaveBeenCalled()
    expect(createPin).not.toHaveBeenCalled()
  },
)

it('ignores late success and failure after a newer manual choice', () => {
  const { map, tap, createPin } = setup()
  startGPS()
  tap(1.5, -2)
  fix()
  fail(2)
  expect(screen.getByTestId('pin-position').textContent).toBe('2.00000° S, 1.50000° E')
  expect(map.jumpTo).not.toHaveBeenCalled()
  expect(createPin).not.toHaveBeenCalled()
})

it('invalidates a pending fix at the start of a marker drag and while continuing with the current choice', () => {
  const { map, tap } = setup()
  click('Place a fishing spot')
  tap(15, 56)
  click('Adjust on map')
  click('Use My Location')
  const marker = markers.at(-1)!
  act(() => marker.fire('dragstart'))
  fix()
  act(() => marker.setLngLat([2, 3]).fire('dragend'))
  click('Use My Location')
  click('Continue to details')
  fix(4, 5, 10, 1)
  expect(map.jumpTo).not.toHaveBeenCalled()
  expect(screen.getByTestId('pin-position').textContent).toBe('3.00000° N, 2.00000° E')
})

it('preserves a filled draft when zooming out during adjustment and ignores a later device result', () => {
  const { map, tap, createPin } = setup()
  click('Place a fishing spot')
  tap(14, 55)
  nameSpot()
  click('Adjust on map')
  click('Use My Location')
  act(() => map.emitZoom(6))
  fix()
  expect(map.jumpTo).not.toHaveBeenCalled()
  expect((screen.getByLabelText('Place name') as HTMLInputElement).value).toBe('Test inlet')
  expect(screen.getByTestId('pin-position').textContent).toBe('55.00000° N, 14.00000° E')
  expect(createPin).not.toHaveBeenCalled()
})

it.each(['Cancel', 'Escape', 'globe', 'leave map', 'sign out', 'swap users', 'unmount'] as const)(
  'invalidates outstanding results on %s, including after re-entering placement', action => {
    const { map, createPin, switchView, unmount } = setup()
    startGPS()
    switch (action) {
      case 'Cancel': click('Cancel'); break
      case 'Escape': fireEvent.keyDown(document, { key: 'Escape' }); break
      case 'globe': act(() => map.emitZoom(6)); act(() => map.emitZoom(10)); break
      case 'leave map': switchView('angler', false); switchView('angler'); break
      case 'sign out': switchView(null); switchView('angler'); break
      case 'swap users': switchView('other'); break
      case 'unmount': unmount(); break
    }
    if (action !== 'unmount') click('Place a fishing spot')
    fix()
    fail(1)
    expect(screen.queryByText('Draft position')).toBeNull()
    expect(screen.queryByText(locationMessages.denied)).toBeNull()
    expect(map.jumpTo).not.toHaveBeenCalled()
    expect(createPin).not.toHaveBeenCalled()
  },
)

it('times out even if the permission prompt never resolves and accepts only an explicit new request', () => {
  vi.useFakeTimers()
  const { map } = setup()
  startGPS()
  act(() => vi.advanceTimersByTime(30001))
  expect(screen.getByText(locationMessages.timeout)).toBeTruthy()
  expect(getCurrentPosition).toHaveBeenCalledTimes(1)
  click('Use My Location')
  fix(1, 2, 300, 0)
  expect(map.jumpTo).not.toHaveBeenCalled()
  fix(3, 4, 25, 1)
  expect(map.jumpTo).toHaveBeenCalledExactlyOnceWith({ center: [4, 3], zoom: 12 })
})

it('uses the saved Public preference for GPS and keeps the reading and map adjustment unsaved', async () => {
  const settings: PinSettingsBackend = { readDefaultVisibility: vi.fn(async () => 'public' as const), saveDefaultVisibility: vi.fn() }
  const { createPin, tap } = setup('angler', settings)
  startGPS()
  fix()
  expect(settings.readDefaultVisibility).not.toHaveBeenCalled()
  expect(createPin).not.toHaveBeenCalled()
  click('Continue to details')
  await waitFor(() => expect((screen.getByLabelText('Public') as HTMLInputElement).checked).toBe(true))
  expect(screen.getByText(/including guests.*exact coordinates/)).toBeTruthy()
  nameSpot()
  click('Adjust on map')
  tap(15, 55)
  expect(createPin).not.toHaveBeenCalled()
  click('Continue to details')
  click('Save fishing spot')
  await screen.findByText('Fishing spot saved.')
  expect(createPin).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ latitude: 55, longitude: 15, visibility: 'public' }))
  expect(settings.readDefaultVisibility).toHaveBeenCalledOnce()
  expect(settings.saveDefaultVisibility).not.toHaveBeenCalled()
})
