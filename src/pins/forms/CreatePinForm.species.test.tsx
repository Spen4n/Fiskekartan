import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import AuthProvider from '../../auth/AuthProvider'
import { SpeciesContext } from '../../species/SpeciesContext'
import { fakeSpeciesBackend, PERCH, PIKE } from '../../species/testing'
import type { AuthBackend, PinsBackend } from '../../supabase/backend'
import { INVALID_SPECIES_MESSAGE, TOO_MANY_SPECIES_MESSAGE } from '../api'
import OwnPinsProvider from '../OwnPinsProvider'
import CreatePinForm from './CreatePinForm'

const ANN = { id: 'ann', email: 'ann@example.test' }

function setup(createPin: PinsBackend['createPin'], withSpecies = true) {
  const auth: AuthBackend = {
    getSession: vi.fn(async () => ANN),
    onAuthStateChange: vi.fn(() => () => {}),
    signUp: vi.fn(),
    signIn: vi.fn(),
    signOut: vi.fn(),
    loadOwnUsername: vi.fn(async () => 'Ann_Angler'),
  }
  const pins: PinsBackend = {
    createPin,
    listOwnPins: vi.fn(async () => ({ pins: [], error: null })),
    setPinVisibility: vi.fn(async () => ({ error: null })),
  }
  render(
    <AuthProvider backend={auth}>
      <OwnPinsProvider backend={pins}>
        <SpeciesContext.Provider value={withSpecies ? fakeSpeciesBackend() : null}>
          <CreatePinForm latitude={1} longitude={2} onClose={() => {}} />
        </SpeciesContext.Provider>
      </OwnPinsProvider>
    </AuthProvider>,
  )
}

async function fillAndPick(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('Place name'), 'Lake')
  await user.click(screen.getByLabelText('No'))
  for (const [query, name] of [
    ['gäd', 'Gädda'],
    ['abb', 'Abborre'],
  ] as const) {
    await user.type(screen.getByLabelText('Search fish species'), query)
    await user.click(await screen.findByRole('button', { name }, { timeout: 2000 }))
    await user.clear(screen.getByLabelText('Search fish species'))
  }
}

describe('CreatePinForm species', () => {
  it('sends the chosen species ids in order', async () => {
    const user = userEvent.setup()
    const createPin = vi.fn(async () => ({ pinId: 'p', error: null }))
    setup(createPin)
    await fillAndPick(user)
    await user.click(screen.getByRole('button', { name: 'Save fishing spot' }))
    await waitFor(() =>
      expect(createPin).toHaveBeenCalledWith(expect.objectContaining({ species: [PIKE.id, PERCH.id] })),
    )
  })

  it('sends the ids in the order set with the reorder buttons', async () => {
    const user = userEvent.setup()
    const createPin = vi.fn(async () => ({ pinId: 'p', error: null }))
    setup(createPin)
    await fillAndPick(user)
    await user.click(screen.getByRole('button', { name: 'Move European perch earlier' }))
    await user.click(screen.getByRole('button', { name: 'Save fishing spot' }))
    await waitFor(() =>
      expect(createPin).toHaveBeenCalledWith(expect.objectContaining({ species: [PERCH.id, PIKE.id] })),
    )
  })

  it('sends no species key when none are chosen, and has no picker without a species backend', async () => {
    const user = userEvent.setup()
    const createPin = vi.fn(async () => ({ pinId: 'p', error: null }))
    setup(createPin, false)
    expect(screen.queryByLabelText('Search fish species')).toBeNull()
    await user.type(screen.getByLabelText('Place name'), 'Lake')
    await user.click(screen.getByLabelText('No'))
    await user.click(screen.getByRole('button', { name: 'Save fishing spot' }))
    await waitFor(() => expect(createPin).toHaveBeenCalled())
    expect(createPin.mock.calls[0]).toEqual([expect.not.objectContaining({ species: expect.anything() })])
  })

  it.each([
    [{ code: '22023', message: 'too_many_species' }, TOO_MANY_SPECIES_MESSAGE],
    [{ code: '22023', message: 'unknown_species' }, INVALID_SPECIES_MESSAGE],
  ])('maps %j to a clear message', async (error, expected) => {
    const user = userEvent.setup()
    setup(vi.fn(async () => ({ pinId: null, error })))
    await fillAndPick(user)
    await act(async () => {
      await user.click(screen.getByRole('button', { name: 'Save fishing spot' }))
    })
    expect((await screen.findByRole('alert')).textContent).toBe(expected)
  })
})
