import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { AuthContext } from '../../auth/AuthContext'
import { SpeciesContext } from '../../species/SpeciesContext'
import { fakeSpeciesBackend, PERCH, PIKE, TROUT } from '../../species/testing'
import type { PinPopupBackend } from '../../supabase/backend'
import { PinPopupBackendContext } from '../popup/PinPopupContext'
import EditPinForm from './EditPinForm'

function setup(speciesIds: number[]) {
  const popup: PinPopupBackend = {
    getPinDetails: vi.fn(), getPinOwnerInfo: vi.fn(), getPrivateNote: vi.fn(), deletePin: vi.fn(),
    listEditPhotos: vi.fn(async () => ({ slots: [], error: null })),
    savePinEdit: vi.fn<PinPopupBackend['savePinEdit']>(async () => ({ imageIds: [], error: null })),
  }
  render(
    <AuthContext.Provider value={{ status: 'signed-in', configured: true, userId: 'owner',
      email: null, username: null, signIn: vi.fn(), signUp: vi.fn(), signOut: vi.fn() }}>
      <PinPopupBackendContext.Provider value={popup}>
        <SpeciesContext.Provider value={fakeSpeciesBackend()}>
          <EditPinForm pinId="existing" pinType="normal"
            initial={{ updatedAt: 'version', name: 'Bay', description: '', permitRequired: 'no', permitInfo: '',
              note: '', speciesIds, visibility: 'public' }} onSaved={vi.fn()} onClose={vi.fn()} />
        </SpeciesContext.Provider>
      </PinPopupBackendContext.Provider>
    </AuthContext.Provider>,
  )
  return popup
}

const chipNames = () =>
  Array.from(document.querySelectorAll('.species-picker__chips .fish-card__name')).map((n) => n.textContent)
const save = () => screen.getByRole('button', { name: 'Save changes' }) as HTMLButtonElement

describe('species order in the edit dialog', () => {
  it('opens in the saved order, is not dirty until reordered, then saves the ordered ids', async () => {
    const user = userEvent.setup()
    const popup = setup([PIKE.id, PERCH.id, TROUT.id])
    await waitFor(() => expect(chipNames()).toEqual(['Northern pike', 'European perch', 'Brown trout']))
    expect(save().disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Move Brown trout earlier' }))
    fireEvent.click(screen.getByRole('button', { name: 'Move Brown trout earlier' }))
    expect(chipNames()).toEqual(['Brown trout', 'Northern pike', 'European perch'])
    expect(save().disabled).toBe(false)
    await user.click(save())
    await waitFor(() => expect(popup.savePinEdit).toHaveBeenCalledTimes(1))
    expect(popup.savePinEdit).toHaveBeenCalledWith('existing', expect.objectContaining({
      changes: { species: [TROUT.id, PIKE.id, PERCH.id] },
    }))
  })

  it('is clean again when the order is moved back', async () => {
    setup([PIKE.id, PERCH.id])
    await screen.findByRole('button', { name: 'Move European perch earlier' })
    fireEvent.click(screen.getByRole('button', { name: 'Move European perch earlier' }))
    expect(save().disabled).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Move European perch later' }))
    expect(save().disabled).toBe(true)
  })
})
