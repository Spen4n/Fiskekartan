import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AuthProvider from '../../auth/AuthProvider'
import type { AuthBackend, PinImagesBackend, PinsBackend } from '../../supabase/backend'
import { PinImagesContext } from '../gallery/PinImagesContext'
import { HEIC_UNSUPPORTED_MESSAGE } from '../gallery/prepareImage'
import OwnPinsProvider from '../OwnPinsProvider'
import CreatePinForm, { CLOSE_WHILE_UPLOADING_MESSAGE, PHOTO_LIMIT_MESSAGE } from './CreatePinForm'
import { PUBLICATION_NOTICE } from './publicationNotice'

// The canvas path is mocked: "prepare" just wraps the file, and rejects HEIC like Chrome would.
vi.mock('../gallery/prepareImage', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../gallery/prepareImage')>()
  return {
    ...actual,
    prepareImage: vi.fn(async (file: File) => {
      if (file.name.endsWith('.heic')) throw new actual.PrepareImageError('heic_unsupported', actual.HEIC_UNSUPPORTED_MESSAGE)
      return { blob: new Blob([file.name], { type: 'image/jpeg' }), contentType: 'image/jpeg', width: 10, height: 10 }
    }),
  }
})

const ANN = { id: 'ann', email: 'ann@example.test' }

const photo = (name: string) => new File(['x'], name, { type: 'image/jpeg' })

function fakeImages(overrides: Partial<PinImagesBackend> = {}) {
  let n = 0
  const backend: PinImagesBackend = {
    requestUpload: vi.fn(async () => {
      n++
      return { ticket: { imageId: `img${n}`, sortOrder: n - 1, path: `u/img${n}`, token: 't' }, error: null }
    }),
    uploadRaw: vi.fn(async () => ({ error: null })),
    processUpload: vi.fn(async () => ({ status: 200, body: { status: 'active' } })),
    listPinImages: vi.fn(async () => ({ slots: [], error: null })),
    getImageUrls: vi.fn(async () => ({ urls: {}, error: null })),
    ...overrides,
  }
  return backend
}

function setup(options: { createPin?: PinsBackend['createPin']; images?: PinImagesBackend; onClose?: () => void } = {}) {
  const auth: AuthBackend = {
    getSession: vi.fn(async () => ANN),
    onAuthStateChange: vi.fn(() => () => {}),
    signUp: vi.fn(),
    signIn: vi.fn(),
    signOut: vi.fn(),
    loadOwnUsername: vi.fn(async () => 'Ann_Angler'),
  }
  const createPin = options.createPin ?? vi.fn(async () => ({ pinId: 'pin-1', error: null }))
  const pins: PinsBackend = {
    createPin,
    listOwnPins: vi.fn(async () => ({ pins: [], error: null })),
    setPinVisibility: vi.fn(async () => ({ error: null })),
  }
  const images = options.images ?? fakeImages()
  const view = render(
    <AuthProvider backend={auth}>
      <OwnPinsProvider backend={pins}>
        <PinImagesContext.Provider value={images}>
          <CreatePinForm latitude={1} longitude={2} onClose={options.onClose ?? (() => {})} />
        </PinImagesContext.Provider>
      </OwnPinsProvider>
    </AuthProvider>,
  )
  return { createPin, images, view }
}

const input = () => screen.getByTestId('pin-photo-input') as HTMLInputElement

async function fillRequired(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('Place name'), 'Lake')
  await user.click(screen.getByLabelText('No'))
}

let urlCounter = 0
beforeEach(() => {
  urlCounter = 0
  URL.createObjectURL = vi.fn(() => `blob:preview-${++urlCounter}`)
  URL.revokeObjectURL = vi.fn()
})
afterEach(() => vi.restoreAllMocks())

describe('CreatePinForm photos: selection', () => {
  it('adds previews in selection order and removes one before saving, revoking its URL', async () => {
    const user = userEvent.setup()
    setup()
    await user.upload(input(), [photo('a.jpg'), photo('b.jpg'), photo('c.jpg')])
    const list = await screen.findByRole('list', { name: 'Selected photos' })
    await waitFor(() => expect(within(list).getAllByRole('img')).toHaveLength(3))
    expect(within(list).getAllByRole('img').map((i) => i.getAttribute('src'))).toEqual([
      'blob:preview-1',
      'blob:preview-2',
      'blob:preview-3',
    ])
    await user.click(screen.getByRole('button', { name: 'Remove photo 2' }))
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:preview-2')
    expect(within(list).getAllByRole('img').map((i) => i.getAttribute('src'))).toEqual(['blob:preview-1', 'blob:preview-3'])
  })

  it('allows at most 7 photos and says so', async () => {
    const user = userEvent.setup()
    setup()
    await user.upload(input(), Array.from({ length: 9 }, (_, i) => photo(`p${i}.jpg`)))
    await waitFor(() => expect(screen.getAllByRole('img')).toHaveLength(7))
    expect(screen.getByText(PHOTO_LIMIT_MESSAGE)).toBeTruthy()
    expect(input().disabled).toBe(true)
  })

  it('shows the HEIC message for a photo the browser cannot read and keeps the others', async () => {
    const user = userEvent.setup()
    setup()
    await user.upload(input(), [photo('a.jpg'), photo('b.heic')])
    expect(await screen.findByText(new RegExp(HEIC_UNSUPPORTED_MESSAGE.slice(0, 30)))).toBeTruthy()
    expect(screen.getAllByRole('img')).toHaveLength(1)
  })

  it('revokes all preview URLs on unmount', async () => {
    const user = userEvent.setup()
    const { view } = setup()
    await user.upload(input(), [photo('a.jpg'), photo('b.jpg')])
    await waitFor(() => expect(screen.getAllByRole('img')).toHaveLength(2))
    view.unmount()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:preview-1')
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:preview-2')
  })
})

describe('CreatePinForm photos: saving', () => {
  it('creates the pin first, then uploads the photos one after the other in order', async () => {
    const user = userEvent.setup()
    const events: string[] = []
    const createPin = vi.fn(async () => {
      events.push('create_pin')
      return { pinId: 'pin-1', error: null }
    })
    const images = fakeImages({
      requestUpload: vi.fn(async (pinId: string) => {
        events.push(`request:${pinId}`)
        const id = `img${events.length}`
        return { ticket: { imageId: id, sortOrder: 0, path: `u/${id}`, token: 't' }, error: null }
      }),
      processUpload: vi.fn(async (id: string) => {
        events.push(`process:${id}`)
        return { status: 200, body: { status: 'active' } }
      }),
    })
    setup({ createPin, images })
    await fillRequired(user)
    await user.upload(input(), [photo('a.jpg'), photo('b.jpg')])
    await waitFor(() => expect(screen.getAllByRole('img')).toHaveLength(2))
    await user.click(screen.getByRole('button', { name: 'Save fishing spot' }))
    expect(await screen.findByText('Fishing spot saved. 2 photos were added.')).toBeTruthy()
    expect(events[0]).toBe('create_pin')
    expect(events.filter((e) => e.startsWith('request:'))).toEqual(['request:pin-1', 'request:pin-1'])
    // Sequential: photo 1 is fully processed before photo 2 is requested.
    expect(events.map((e) => e.split(':')[0])).toEqual(['create_pin', 'request', 'process', 'request', 'process'])
    expect(createPin).toHaveBeenCalledTimes(1)
  })

  it('uploads nothing when create_pin fails, and keeps the form open', async () => {
    const user = userEvent.setup()
    const images = fakeImages()
    setup({ createPin: vi.fn(async () => ({ pinId: null, error: { code: 'FK001', message: 'quota_exceeded' } })), images })
    await fillRequired(user)
    await user.upload(input(), [photo('a.jpg')])
    await waitFor(() => expect(screen.getAllByRole('img')).toHaveLength(1))
    await user.click(screen.getByRole('button', { name: 'Save fishing spot' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/limit for new fishing spots/)
    expect(images.requestUpload).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Save fishing spot' })).toBeTruthy()
  })

  it('reports partial failure, retries only the failed photo and never creates the pin twice', async () => {
    const user = userEvent.setup()
    const images = fakeImages({
      processUpload: vi.fn(async (id: string) =>
        id === 'img2' ? { status: 422, body: { error: 'image_invalid' } } : { status: 200, body: { status: 'active' } },
      ),
    })
    const { createPin } = setup({ images })
    await fillRequired(user)
    await user.upload(input(), [photo('a.jpg'), photo('b.jpg'), photo('c.jpg')])
    await waitFor(() => expect(screen.getAllByRole('img')).toHaveLength(3))
    await user.click(screen.getByRole('button', { name: 'Save fishing spot' }))

    expect(await screen.findByText('Fishing spot saved. 2 of 3 photos were added.')).toBeTruthy()
    const progress = screen.getByRole('list', { name: 'Photo upload progress' })
    const rows = within(progress).getAllByRole('listitem').map((li) => li.textContent)
    expect(rows[0]).toBe('Photo 1: Done')
    expect(rows[1]).toMatch(/^Photo 2: Failed\. This file is not a valid image/)
    expect(rows[2]).toBe('Photo 3: Done')
    expect(screen.queryByRole('button', { name: 'Save fishing spot' })).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Retry failed photos' }))
    expect(await screen.findByText('Fishing spot saved. 3 photos were added.')).toBeTruthy()
    expect(images.requestUpload).toHaveBeenCalledTimes(4) // 3 + one new request for the failed photo only
    expect(images.processUpload).toHaveBeenCalledTimes(4)
    expect(createPin).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: 'Retry failed photos' })).toBeNull()
  })

  it('re-runs process-upload for the same image after a transient processing failure', async () => {
    const user = userEvent.setup()
    let first = true
    const images = fakeImages({
      processUpload: vi.fn(async () => {
        if (first) return { status: 503, body: { error: 'processing_failed_transient' } }
        return { status: 200, body: { status: 'active' } }
      }),
    })
    setup({ images })
    await fillRequired(user)
    await user.upload(input(), [photo('a.jpg')])
    await waitFor(() => expect(screen.getAllByRole('img')).toHaveLength(1))
    await user.click(screen.getByRole('button', { name: 'Save fishing spot' }))
    // The built-in single retry also gets 503, so the photo ends as failed.
    expect(await screen.findByText('Fishing spot saved. 0 of 1 photos were added.')).toBeTruthy()
    first = false
    await user.click(screen.getByRole('button', { name: 'Retry failed photos' }))
    expect(await screen.findByText('Fishing spot saved. 1 photo was added.')).toBeTruthy()
    expect(images.requestUpload).toHaveBeenCalledTimes(1)
  })

  it('saves without photos as before', async () => {
    const user = userEvent.setup()
    const { images } = setup()
    await fillRequired(user)
    await user.click(screen.getByRole('button', { name: 'Save fishing spot' }))
    expect(await screen.findByText('Fishing spot saved.')).toBeTruthy()
    expect(images.requestUpload).not.toHaveBeenCalled()
  })

  it('asks before closing while an upload is running', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    let release: (v: { status: number; body: unknown }) => void = () => {}
    const images = fakeImages({
      processUpload: vi.fn(() => new Promise<{ status: number; body: unknown }>((r) => (release = r))),
    })
    setup({ images, onClose })
    await fillRequired(user)
    await user.upload(input(), [photo('a.jpg')])
    await waitFor(() => expect(screen.getAllByRole('img')).toHaveLength(1))
    await user.click(screen.getByRole('button', { name: 'Save fishing spot' }))
    await screen.findByText('Fishing spot saved. Adding photos…')
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.getByText(CLOSE_WHILE_UPLOADING_MESSAGE)).toBeTruthy()
    expect(onClose).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Close anyway' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    release({ status: 200, body: { status: 'active' } })
  })
})

describe('CreatePinForm visibility', () => {
  it('sends private by default and shows no notice', async () => {
    const user = userEvent.setup()
    const { createPin } = setup()
    expect(screen.queryByText(PUBLICATION_NOTICE)).toBeNull()
    await fillRequired(user)
    await user.click(screen.getByRole('button', { name: 'Save fishing spot' }))
    await waitFor(() => expect(createPin).toHaveBeenCalledWith(expect.objectContaining({ visibility: 'private' })))
  })

  it('sends public and shows the publication notice when Public is chosen', async () => {
    const user = userEvent.setup()
    const { createPin } = setup()
    await user.click(screen.getByLabelText('Public'))
    expect(screen.getByText(PUBLICATION_NOTICE)).toBeTruthy()
    await fillRequired(user)
    await user.click(screen.getByRole('button', { name: 'Save fishing spot' }))
    await waitFor(() => expect(createPin).toHaveBeenCalledWith(expect.objectContaining({ visibility: 'public' })))
  })

  it('shows the restricted-area message for a public spot in a restricted area', async () => {
    const user = userEvent.setup()
    setup({ createPin: vi.fn(async () => ({ pinId: null, error: { code: 'FK003', message: 'restricted_area' } })) })
    await user.click(screen.getByLabelText('Public'))
    await fillRequired(user)
    await user.click(screen.getByRole('button', { name: 'Save fishing spot' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/restricted area/)
  })
})
