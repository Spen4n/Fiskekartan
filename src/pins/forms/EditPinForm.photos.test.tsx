import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthContext } from '../../auth/AuthContext'
import type { EditPhotoSlot, PinImagesBackend, PinPopupBackend } from '../../supabase/backend'
import { PinImagesContext } from '../gallery/PinImagesContext'
import { prepareImage } from '../gallery/prepareImage'
import { PinPopupBackendContext } from '../popup/PinPopupContext'
import EditPinForm from './EditPinForm'

vi.mock('../gallery/prepareImage', () => ({ prepareImage: vi.fn() }))

function setup(options: { slots?: EditPhotoSlot[]; popup?: Partial<PinPopupBackend>; images?: Partial<PinImagesBackend>; copy?: boolean } = {}) {
  const images: PinImagesBackend = {
    listPinImages: vi.fn(),
    getImageUrls: vi.fn<PinImagesBackend['getImageUrls']>(async ids => ({ urls: Object.fromEntries(ids.map(id => [id, '/photo/' + id])), error: null })),
    requestUpload: vi.fn(async (_pin, _type, _size, id) => ({
      ticket: { imageId: id!, sortOrder: 1, path: 'raw/' + id, token: 'test' }, error: null,
    })),
    uploadRaw: vi.fn(async () => ({ error: null })),
    processUpload: vi.fn(async () => ({ status: 200, body: { status: 'active' } })),
    ...options.images,
  }
  const popup: PinPopupBackend = {
    getPinDetails: vi.fn(), getPinOwnerInfo: vi.fn(), getPrivateNote: vi.fn(), deletePin: vi.fn(),
    listEditPhotos: vi.fn(async () => ({ slots: options.slots ?? [], error: null })),
    savePinEdit: vi.fn<PinPopupBackend['savePinEdit']>(async (_pin, edit) => ({ imageIds: edit.photoSizes.map((_, i) => 'new-' + i), error: null })),
    ...options.popup,
  }
  const onSaved = vi.fn()
  const onClose = vi.fn()
  render(
    <AuthContext.Provider value={{ status: 'signed-in', configured: true, userId: 'owner',
      email: null, username: null, signIn: vi.fn(), signUp: vi.fn(), signOut: vi.fn() }}>
      <PinPopupBackendContext.Provider value={popup}>
        <PinImagesContext.Provider value={images}>
          <EditPinForm pinId="existing" pinType={options.copy ? 'favorite' : 'normal'}
            initial={{ updatedAt: 'version', name: 'Bay', description: '', permitRequired: 'no',
              note: '', speciesIds: [], visibility: options.copy ? 'private' : 'public' }} onSaved={onSaved} onClose={onClose} />
        </PinImagesContext.Provider>
      </PinPopupBackendContext.Provider>
    </AuthContext.Provider>,
  )
  return { popup, images, onClose, onSaved }
}

const file = (name: string) => new File(['abc'], name, { type: 'image/jpeg' })
const save = () => screen.getByRole('button', { name: 'Save changes' })
const active: EditPhotoSlot = { imageId: 'old', sortOrder: 0, state: 'active' }
beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:photo')
  URL.revokeObjectURL = vi.fn()
  vi.mocked(prepareImage).mockReset().mockImplementation(async f => ({ blob: f, width: 5, height: 5, contentType: 'image/jpeg' }))
})
afterEach(() => vi.restoreAllMocks())

describe('photo edits on an existing pin', () => {
  it('previews local files and uploads only IDs assigned by the confirmed private edit', async () => {
    const user = userEvent.setup()
    const { popup, images, onClose, onSaved } = setup({ slots: [active] })
    await screen.findByAltText('Saved photo 1')
    await user.click(screen.getByLabelText('Private (default)'))
    await user.type(screen.getByLabelText('Description'), 'Quiet water')
    await user.upload(screen.getByLabelText('Photos (optional)'), file('bay.jpg'))
    await screen.findByAltText('Photo 1 preview')
    expect(images.requestUpload).not.toHaveBeenCalled()
    await user.click(save())
    expect(await screen.findByText('Spot saved as private. 1 of 1 photos added.')).toBeTruthy()
    expect(popup.savePinEdit).toHaveBeenCalledExactlyOnceWith('existing', expect.objectContaining({
      visibility: 'private', changes: { description: 'Quiet water' }, photoSizes: [3],
    }))
    expect(images.requestUpload).toHaveBeenCalledExactlyOnceWith('existing', 'image/jpeg', 3, 'new-0')
    expect(images.processUpload).toHaveBeenCalledExactlyOnceWith('new-0')
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(onSaved).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('shows an invalid file and still previews the valid selection', async () => {
    const user = userEvent.setup()
    vi.mocked(prepareImage).mockRejectedValueOnce(new Error('This file is damaged.'))
    const { images } = setup()
    await user.upload(await screen.findByLabelText('Photos (optional)'), [file('bad.jpg'), file('good.jpg')])
    expect(await screen.findByText('bad.jpg: This file is damaged.')).toBeTruthy()
    expect(await screen.findAllByAltText(/preview/)).toHaveLength(1)
    expect(images.requestUpload).not.toHaveBeenCalled()
  })

  it('requires confirmation, supports undo and keeps the photo and pin on a rejected removal', async () => {
    const user = userEvent.setup()
    const { popup, onClose } = setup({ slots: [active], popup: {
      savePinEdit: vi.fn(async () => ({ imageIds: null, error: { code: 'FK002', message: 'not_owner' } })),
    } })
    const remove = await screen.findByRole('button', { name: 'Remove saved photo 1' })
    await user.click(remove)
    await user.click(screen.getByRole('button', { name: 'Keep photo' }))
    expect(popup.savePinEdit).not.toHaveBeenCalled()
    await user.click(remove)
    await user.click(screen.getByRole('button', { name: 'Confirm removal' }))
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect((save() as HTMLButtonElement).disabled).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Remove saved photo 1' }))
    await user.click(screen.getByRole('button', { name: 'Confirm removal' }))
    await user.click(save())
    expect(await screen.findByText(/Only the owner/)).toBeTruthy()
    expect(screen.getByAltText('Saved photo 1')).toBeTruthy()
    expect(popup.deletePin).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('counts all seven hidden slots and replaces one only with the copy owner’s confirmation', async () => {
    const user = userEvent.setup()
    const { popup, images } = setup({ copy: true, slots: Array.from({ length: 7 }, (_, sortOrder) =>
      ({ state: 'unavailable', sortOrder, imageId: null })) })
    const input = await screen.findByLabelText<HTMLInputElement>('Photos (optional)')
    expect(input.disabled).toBe(true)
    expect(images.getImageUrls).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Remove saved photo 4' }))
    expect(screen.getByRole('alertdialog').textContent).toContain('no longer return')
    await user.click(screen.getByRole('button', { name: 'Confirm removal' }))
    await user.upload(input, [file('one.jpg'), file('extra.jpg')])
    await screen.findByAltText('Photo 1 preview')
    expect(screen.getByText(/did not fit/)).toBeTruthy()
    expect(input.disabled).toBe(true)
    await user.click(save())
    await screen.findByText('Spot saved as private. 1 of 1 photos added.')
    expect(popup.savePinEdit).toHaveBeenCalledWith('existing', expect.objectContaining({ releaseSlots: [3], removeImages: [], photoSizes: [3] }))
  })

  it('counts unfinished uploads and unsigned active slots, and can cancel a reservation', async () => {
    const user = userEvent.setup()
    const { popup } = setup({ slots: [active, { state: 'reserved', imageId: 'pending', sortOrder: 3 }],
      images: { getImageUrls: vi.fn(async () => ({ urls: null, error: { code: 'offline' } })) } })
    expect(await screen.findByText('2 of 7 slots occupied.')).toBeTruthy()
    expect(await screen.findByText(/Some photo previews/)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Remove saved photo 4' }))
    expect(screen.getByRole('alertdialog').textContent).toMatch(/Cancel this unfinished/)
    await user.click(screen.getByRole('button', { name: 'Confirm removal' }))
    await user.click(save())
    expect(popup.savePinEdit).toHaveBeenCalledWith('existing', expect.objectContaining({ removeImages: ['pending'] }))
  })

  it('starts no upload after a refused combined change, even when a new file was selected', async () => {
    const user = userEvent.setup()
    const { images } = setup({ popup: { savePinEdit: vi.fn(async () => ({ imageIds: null, error: { code: 'FK005' } })) } })
    await user.upload(await screen.findByLabelText('Photos (optional)'), file('test.jpg'))
    await screen.findByAltText('Photo 1 preview')
    await user.click(screen.getByLabelText('Private (default)'))
    await user.click(save())
    expect(await screen.findByText(/Check the occupied slots/)).toBeTruthy()
    expect(images.requestUpload).not.toHaveBeenCalled()
    expect(images.uploadRaw).not.toHaveBeenCalled()
    expect(screen.queryByText(/Spot saved as private/)).toBeNull()
  })

  it('retries only the failed reserved upload and never repeats the successful database edit', async () => {
    const user = userEvent.setup()
    const request = vi.fn<PinImagesBackend['requestUpload']>()
    let first = true
    request.mockImplementation(async (_pin, _type, _size, id) => {
      if (id === 'new-1' && first) { first = false; throw new Error('offline') }
      return { ticket: { imageId: id!, sortOrder: 0, path: id!, token: 'test' }, error: null }
    })
    const { popup, images } = setup({ images: { requestUpload: request } })
    await user.upload(await screen.findByLabelText('Photos (optional)'), [file('first.jpg'), file('second.jpg')])
    await screen.findByAltText('Photo 2 preview')
    await user.click(save())
    await screen.findByText(/1 of 2 photos added/)
    await user.click(await screen.findByRole('button', { name: 'Retry failed photos' }))
    await screen.findByText(/2 of 2 photos added/)
    expect(request.mock.calls.map(call => call[3])).toEqual(['new-0', 'new-1', 'new-1'])
    expect(images.processUpload).toHaveBeenCalledTimes(2)
    expect(popup.savePinEdit).toHaveBeenCalledTimes(1)
  })

  it('recovers a lost raw-upload reply by processing the same reserved ID', async () => {
    const user = userEvent.setup()
    const { images } = setup({ images: { uploadRaw: vi.fn(async () => { throw new Error('lost reply') }) } })
    await user.upload(await screen.findByLabelText('Photos (optional)'), file('bay.jpg'))
    await screen.findByAltText('Photo 1 preview')
    await user.click(save())
    await screen.findByText('Spot saved as public. 1 of 1 photos added.')
    expect(images.requestUpload).toHaveBeenCalledTimes(1)
    expect(images.processUpload).toHaveBeenCalledExactlyOnceWith('new-0')
  })

  it('refuses to upload bytes when the returned ticket belongs to a different reservation', async () => {
    const user = userEvent.setup()
    const { images } = setup({ images: { requestUpload: vi.fn(async () => ({
      ticket: { imageId: 'wrong', sortOrder: 1, path: 'raw/wrong', token: 'wrong' }, error: null,
    })) } })
    await user.upload(await screen.findByLabelText('Photos (optional)'), file('bay.jpg'))
    await screen.findByAltText('Photo 1 preview')
    await user.click(save())
    await screen.findByText(/Failed\. The photo couldn't be uploaded/)
    expect(images.uploadRaw).not.toHaveBeenCalled()
    expect(images.processUpload).not.toHaveBeenCalled()
  })

  it('handles a failed slot listing without guessing capacity', async () => {
    const listEditPhotos = vi.fn<PinPopupBackend['listEditPhotos']>()
      .mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ slots: [active], error: null })
    setup({ popup: { listEditPhotos } })
    expect(await screen.findByText(/Could not load the photos/)).toBeTruthy()
    expect(screen.queryByLabelText('Photos (optional)')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Reload photos' }))
    await waitFor(() => expect(screen.getByAltText('Saved photo 1')).toBeTruthy())
  })
})
