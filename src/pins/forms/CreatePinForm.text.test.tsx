import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import AuthProvider from '../../auth/AuthProvider'
import type { AuthBackend, PinsBackend } from '../../supabase/backend'
import { describePinError, TEXT_TOO_LONG_MESSAGE } from '../api'
import OwnPinsProvider from '../OwnPinsProvider'
import CreatePinForm, { DESCRIPTION_HELP, MAX_DESCRIPTION, MAX_NOTE, NOTE_HELP } from './CreatePinForm'

const ANN = { id: 'ann', email: 'ann@example.test' }

function setup(createPin: PinsBackend['createPin']) {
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
        <CreatePinForm latitude={1} longitude={2} onClose={() => {}} />
      </OwnPinsProvider>
    </AuthProvider>,
  )
}

async function fillRequired(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('Place name'), 'Lake')
  await user.click(screen.getByLabelText('No'))
}

describe('CreatePinForm description and private notes', () => {
  it('has labelled fields with helper texts and limits', () => {
    setup(vi.fn(async () => ({ pinId: 'p', error: null })))
    const description = screen.getByLabelText('Description (optional)')
    const note = screen.getByLabelText('Private notes (optional)')
    expect(screen.getByText(DESCRIPTION_HELP)).toBeTruthy()
    expect(screen.getByText(NOTE_HELP)).toBeTruthy()
    expect(description.getAttribute('maxlength')).toBe(String(MAX_DESCRIPTION))
    expect(note.getAttribute('maxlength')).toBe(String(MAX_NOTE))
    expect(screen.getByTestId('description-count').textContent).toBe('0 / 2000')
    fireEvent.change(note, { target: { value: 'abc' } })
    expect(screen.getByTestId('note-count').textContent).toBe('3 / 5000')
  })

  it('sends trimmed description and note', async () => {
    const user = userEvent.setup()
    const createPin = vi.fn(async () => ({ pinId: 'p', error: null }))
    setup(createPin)
    await fillRequired(user)
    await user.type(screen.getByLabelText('Description (optional)'), '  Good perch spot  ')
    await user.type(screen.getByLabelText('Private notes (optional)'), '  Secret bay  ')
    await user.click(screen.getByRole('button', { name: 'Save fishing spot' }))
    await waitFor(() =>
      expect(createPin).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'Good perch spot', note: 'Secret bay' }),
      ),
    )
  })

  it('omits empty or whitespace-only description and note', async () => {
    const user = userEvent.setup()
    const createPin = vi.fn(async () => ({ pinId: 'p', error: null }))
    setup(createPin)
    await fillRequired(user)
    await user.type(screen.getByLabelText('Description (optional)'), '   ')
    await user.click(screen.getByRole('button', { name: 'Save fishing spot' }))
    await waitFor(() => expect(createPin).toHaveBeenCalled())
    const sent = (createPin.mock.calls[0] as unknown[])[0]
    expect(sent).not.toHaveProperty('description')
    expect(sent).not.toHaveProperty('note')
  })

  it('maps a length check violation to a clear message', async () => {
    const user = userEvent.setup()
    setup(
      vi.fn(async () => ({
        pinId: null,
        error: { code: '23514', message: 'violates check constraint "pin_private_notes_note_check"' },
      })),
    )
    await fillRequired(user)
    await act(async () => {
      await user.click(screen.getByRole('button', { name: 'Save fishing spot' }))
    })
    expect((await screen.findByRole('alert')).textContent).toBe(TEXT_TOO_LONG_MESSAGE)
    expect(describePinError({ code: '23514', message: 'pins_permit_info_check' })).not.toBe(TEXT_TOO_LONG_MESSAGE)
  })
})

describe('optional fishing permit information', () => {
  it.each([['Yes', 'yes'], ['No','no'], ["Don't know",'unknown']])('saves permit text when the required choice is %s', async (label, required) => {
    const createPin = vi.fn<PinsBackend['createPin']>(async () => ({ pinId: 'spot', error: null }))
    setup(createPin)
    fireEvent.change(screen.getByLabelText('Place name'), { target: { value: 'Cove' } })
    fireEvent.change(screen.getByLabelText('Fishing permit information (optional)'), { target: { value: '  Ask at the pier.  ' } })
    fireEvent.click(screen.getByRole('button', { name:'Save fishing spot' }))
    await screen.findByText('Choose whether a fishing permit is required.')
    expect(createPin).not.toHaveBeenCalled()
    fireEvent.click(screen.getByLabelText(label))
    fireEvent.click(screen.getByRole('button', { name:'Save fishing spot' }))
    await screen.findByText('Fishing spot saved.')
    expect(createPin).toHaveBeenCalledWith(expect.objectContaining({ permitRequired:required, permitInfo:'Ask at the pier.' }))
  })

  it('limits a pasted value to 500 Unicode code points, displays the counter and keeps whole supplementary characters', async () => {
    const createPin = vi.fn<PinsBackend['createPin']>(async () => ({ pinId: 'spot', error: null }))
    setup(createPin)
    const field = screen.getByLabelText<HTMLTextAreaElement>('Fishing permit information (optional)')
    expect(document.getElementById(field.getAttribute('aria-describedby')!)?.textContent).toBe('0 / 500')
    const limit = '🐟'.repeat(500)
    fireEvent.change(field, { target: { value: limit + 'ö' } })
    expect(field.value).toBe(limit)
    expect(document.getElementById(field.getAttribute('aria-describedby')!)?.textContent).toBe('500 / 500')
    const user = userEvent.setup()
    await fillRequired(user)
    await user.click(screen.getByRole('button', { name:'Save fishing spot' }))
    await screen.findByText('Fishing spot saved.')
    expect(createPin).toHaveBeenCalledWith(expect.objectContaining({ permitInfo: limit }))
  })

  it('allows blank permit information and describes a server length rejection', async () => {
    const createPin = vi.fn<PinsBackend['createPin']>(async () => ({ pinId: 'spot', error: null }))
    setup(createPin)
    const user = userEvent.setup()
    await fillRequired(user)
    fireEvent.change(screen.getByLabelText('Fishing permit information (optional)'), { target: { value: '  ' } })
    await user.click(screen.getByRole('button', { name:'Save fishing spot' }))
    await screen.findByText('Fishing spot saved.')
    expect(createPin.mock.calls[0][0].permitInfo).toBeUndefined()
    expect(describePinError({code:'23514', message:'pins_permit_info_check'})).toMatch(/permit information.*500/)
  })
})
