import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { AuthContext } from '../auth/AuthContext'
import MainMenuOverlay from '../components/MainMenuOverlay'
import { ModerationContext } from '../moderation/ModerationContext'
import type { ModerationApi } from '../moderation/moderationApi'
import type { PinsBackend, PinSettingsBackend, PinVisibility } from '../supabase/backend'
import CreatePinForm from './forms/CreatePinForm'
import OwnPinsProvider from './OwnPinsProvider'
import { PinSettingsContext } from './usePinVisibilityPreference'

function setup(start: 'menu' | 'draft', initial: PinVisibility = 'private', read?: PinSettingsBackend['readDefaultVisibility']) {
  const settings = new Map<string, PinVisibility>([['angler', initial]])
  const readDefaultVisibility = vi.fn<PinSettingsBackend['readDefaultVisibility']>(read ?? (async id => settings.get(id) ?? 'private'))
  const saveDefaultVisibility = vi.fn<PinSettingsBackend['saveDefaultVisibility']>(async (id, value) => { settings.set(id, value) })
  const backend = { readDefaultVisibility, saveDefaultVisibility }
  const createPin = vi.fn<PinsBackend['createPin']>(async () => ({ pinId: 'spot', error: null }))
  const pins = { createPin, listOwnPins: vi.fn(), setPinVisibility: vi.fn() }
  const moderation = { factors: vi.fn(async () => []) }
  function tree(mode: 'menu' | 'draft', userId: string | null, opening: number) {
    return <AuthContext.Provider value={{
      userId, configured: true, status: userId ? 'signed-in' : 'signed-out', email: null,
      username: null, signIn: vi.fn(), signOut: vi.fn(), signUp: vi.fn()
    }}>
      <OwnPinsProvider backend={pins}><PinSettingsContext.Provider value={backend}>
        <ModerationContext.Provider value={{ api: moderation as unknown as ModerationApi, access: null, refresh: vi.fn() }}>
          {mode === 'menu' ? <MainMenuOverlay /> :
            <CreatePinForm key={opening} latitude={58} longitude={15} onClose={vi.fn()} />}
        </ModerationContext.Provider>
      </PinSettingsContext.Provider></OwnPinsProvider>
    </AuthContext.Provider>
  }
  const view = render(tree(start, 'angler', 0))
  return {
    ...backend, settings, createPin, moderation, pins,
    show: (mode: 'menu' | 'draft', userId: string | null, opening = 0) => view.rerender(tree(mode, userId, opening))
  }
}
const selected = (name: string) => (screen.getByRole('radio', { name }) as HTMLInputElement).checked
const saveSpot = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Save fishing spot' })
const select = () => screen.getByRole<HTMLSelectElement>('combobox', { name: 'Default visibility for new fishing spots' })
function openOptions() {
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Main menu' })).getByRole('button', { name: 'Options' }))
}
function fillRequired() {
  fireEvent.change(screen.getByLabelText('Place name'), { target: { value: 'Cove' } })
  fireEvent.click(screen.getByLabelText('Yes'))
}

it('saves only on explicit confirmation, reloads the account preference after sign-out and keeps MFA reachable in Options', async () => {
  const test = setup('menu')
  expect(test.readDefaultVisibility).not.toHaveBeenCalled()
  openOptions()
  await waitFor(() => expect(select().value).toBe('private'))
  fireEvent.change(select(), { target: { value: 'public' } })
  expect(screen.getByText(/including guests.*exact coordinates/)).toBeTruthy()
  expect(test.saveDefaultVisibility).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Save default visibility' }))
  await screen.findByText('Default visibility saved.')
  expect(test.saveDefaultVisibility).toHaveBeenCalledExactlyOnceWith('angler', 'public')
  expect(test.createPin).not.toHaveBeenCalled()
  expect(test.pins.setPinVisibility).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Authenticator' }))
  await screen.findByRole('button', { name: 'Set up authenticator' })
  test.show('menu', null)
  expect(screen.queryByRole('dialog')).toBeNull()
  test.show('menu', 'other')
  openOptions()
  await waitFor(() => expect(select().value).toBe('private'))
  test.show('menu', null)
  test.show('menu', 'angler')
  openOptions()
  await waitFor(() => expect(select().value).toBe('public'))
})

it('retains the proposed default on failed save and only acknowledges a confirmed retry', async () => {
  const test = setup('menu')
  openOptions()
  await waitFor(() => expect(select().value).toBe('private'))
  test.saveDefaultVisibility.mockRejectedValueOnce(new Error('network'))
  fireEvent.change(select(), { target: { value: 'public' } })
  const save = screen.getByRole('button', { name: 'Save default visibility' })
  fireEvent.click(save)
  await screen.findByText(/could not confirm the saved default/i)
  expect(select().value).toBe('public')
  expect(test.settings.get('angler')).toBe('private')
  expect(screen.queryByText('Default visibility saved.')).toBeNull()
  fireEvent.click(save)
  await screen.findByText('Default visibility saved.')
  expect(test.settings.get('angler')).toBe('public')
})

it('can explicitly restore Private after an ambiguous Public save even if the last known value was Private', async () => {
  const test = setup('menu')
  openOptions()
  await waitFor(() => expect(select().value).toBe('private'))
  test.saveDefaultVisibility.mockImplementationOnce(async (id, value) => {
    test.settings.set(id, value)
    throw new Error('acknowledgement lost')
  })
  fireEvent.change(select(), { target: { value: 'public' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save default visibility' }))
  await screen.findByText(/could not confirm the saved default/i)
  fireEvent.change(select(), { target: { value: 'private' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save default visibility' }))
  await screen.findByText('Default visibility saved.')
  expect(test.saveDefaultVisibility).toHaveBeenLastCalledWith('angler', 'private')
  expect(test.settings.get('angler')).toBe('private')
})

it('distinguishes an unreadable Options value from a saved Private default and allows a fresh read', async () => {
  const test = setup('menu', 'public')
  test.readDefaultVisibility.mockRejectedValueOnce(new Error('network'))
  openOptions()
  await screen.findByText('Could not load your saved default.')
  expect(select().value).toBe('')
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  await waitFor(() => expect(select().value).toBe('public'))
  expect(test.saveDefaultVisibility).not.toHaveBeenCalled()
})

it('shows a fresh saved default at each opening and an individual override never writes settings', async () => {
  const test = setup('draft', 'public')
  await waitFor(() => expect(selected('Public')).toBe(true))
  expect(screen.getByText(/including guests.*exact coordinates/)).toBeTruthy()
  fireEvent.click(screen.getByLabelText('Private'))
  fillRequired()
  fireEvent.click(saveSpot())
  await screen.findByText('Fishing spot saved.')
  expect(test.createPin).toHaveBeenCalledWith(expect.objectContaining({ visibility: 'private' }))
  expect(test.settings.get('angler')).toBe('public')
  expect(test.saveDefaultVisibility).not.toHaveBeenCalled()
  test.show('draft', 'angler', 1)
  await waitFor(() => expect(selected('Public')).toBe(true))
  test.settings.set('angler', 'private') // A change made by a second session.
  test.show('draft', 'angler', 2)
  await waitFor(() => expect(saveSpot().disabled).toBe(false))
  expect(selected('Private')).toBe(true)
})

it.each([['Private', 'public'], ['Public', 'private']] as const)('preserves an explicit %s selection when the opposite default arrives late', async (manual, stored) => {
  let resolve!: (value: PinVisibility) => void
  const test = setup('draft', stored, () => new Promise(done => { resolve = done }))
  fillRequired()
  expect(saveSpot().disabled).toBe(true)
  fireEvent.submit(saveSpot().closest('form')!)
  expect(test.createPin).not.toHaveBeenCalled()
  fireEvent.click(screen.getByLabelText(manual))
  expect(saveSpot().disabled).toBe(false)
  await act(async () => resolve(stored))
  expect(selected(manual)).toBe(true)
  fireEvent.click(saveSpot())
  await screen.findByText('Fishing spot saved.')
  expect(test.createPin).toHaveBeenCalledWith(expect.objectContaining({ visibility: manual.toLowerCase() }))
})

it('saves explicitly Private on a failed read even after a previous successful Public read', async () => {
  const test = setup('draft', 'public')
  await waitFor(() => expect(selected('Public')).toBe(true))
  test.readDefaultVisibility.mockRejectedValueOnce(new Error('unavailable'))
  test.show('draft', 'angler', 1)
  await screen.findByText(/could not be loaded.*private is preselected/i)
  expect(selected('Private')).toBe(true)
  fillRequired()
  fireEvent.click(saveSpot())
  await screen.findByText('Fishing spot saved.')
  expect(test.createPin).toHaveBeenCalledWith(expect.objectContaining({ visibility: 'private' }))
})

it('ignores a previous account response even when its transport completes after cancellation', async () => {
  let first!: (value: PinVisibility) => void
  const test = setup('draft', 'private', id => id === 'angler' ? new Promise(resolve => { first = resolve }) : Promise.resolve('private'))
  test.show('draft', 'other', 1)
  await waitFor(() => expect(saveSpot().disabled).toBe(false))
  await act(async () => first('public'))
  expect(selected('Private')).toBe(true)
  expect(test.readDefaultVisibility.mock.calls[0][1].aborted).toBe(true)
})
