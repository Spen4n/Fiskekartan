import { sampleReader } from '../../species/catalogue.fixtures.test-support'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AuthProvider from '../../auth/AuthProvider'
import { useAuth } from '../../auth/AuthContext'
import { FLOTET_V1 } from '../../pin-design/defaults'
import { fakeSpeciesBackend, CHAR, GARFISH, PERCH, PIKE, TROUT } from '../../species/testing'
import { PUBLICATION_NOTICE } from '../forms/publicationNotice'
import { SpeciesContext } from '../../species/SpeciesContext'
import type {
  AuthBackend,
  OwnPin,
  PinDetails,
  PinImagesBackend,
  PinOwnerInfo,
  PinPopupBackend,
  PinsBackend,
} from '../../supabase/backend'
import { fakeWebGL, resetFakeWebGL } from '../../test/fakeWebGL'
import { PinImagesContext } from '../gallery/PinImagesContext'
import { useOwnPins } from '../OwnPinsContext'
import OwnPinsProvider from '../OwnPinsProvider'
import { DELETE_CONFIRM_TEXT } from './ConfirmDelete'
import PinPopupProvider from './PinPopupProvider'
import { ModerationContext } from '../../moderation/ModerationContext'
import type { ModerationApi } from '../../moderation/moderationApi'
import { usePinPopup } from './PinPopupContext'
import PinPopupView, { type PinPopupViewProps } from './PinPopupView'

vi.mock('three', async (importOriginal) =>
  (await import('../../test/fakeWebGL')).withFakeWebGL(await importOriginal<object>()),
)

const ANN = { id: 'ann', email: 'ann@example.test' }

const details = (over: Partial<PinDetails> = {}): PinDetails => ({
  updatedAt: '2026-11-26T10:00:00.123456Z',
  id: 'p1',
  name: 'Storsjöviken',
  description: 'A nice bay.',
  permitRequired: 'no',
  permitInfo: null,
  visibility: 'public',
  pinType: 'normal',
  ...over,
})
const ownPin = (over: Partial<OwnPin> = {}): OwnPin => ({
  id: 'p1',
  name: 'Storsjöviken',
  latitude: 1,
  longitude: 2,
  permitRequired: 'no',
  visibility: 'public',
  pinType: 'normal',
  createdAt: '2026-01-01T00:00:00Z',
  ...over,
})

function Opener({ id = 'p1', personalListOpen }: { id?: string; personalListOpen: boolean }) {
  // Owner-list scenarios also exercise refresh of a previously requested collection.
  useOwnPins(personalListOpen)
  const { status } = useAuth()
  const { openPinPopup } = usePinPopup()
  if (status === 'loading') return null
  return (
    <button type="button" onClick={() => openPinPopup(id)}>
      open-popup
    </button>
  )
}

interface Options {
  reports?: ModerationApi
  own?: OwnPin[]
  popup?: Partial<PinPopupBackend>
  pins?: Partial<PinsBackend>
  images?: Partial<PinImagesBackend>
  species?: Parameters<typeof fakeSpeciesBackend>[0]
  info?: PinOwnerInfo | null
}

function setup(options: Options = {}) {
  const auth: AuthBackend = {
    getSession: vi.fn(async () => ANN),
    onAuthStateChange: vi.fn(() => () => {}),
    signUp: vi.fn(),
    signIn: vi.fn(),
    signOut: vi.fn(),
    loadOwnUsername: vi.fn(async () => 'Ann'),
  }
  const listOwnPins = vi.fn(async () => ({ pins: options.own ?? [], error: null }))
  const pins: PinsBackend = {
    createPin: vi.fn(),
    listOwnPins,
    setPinVisibility: vi.fn(async () => ({ error: null })),
    ...options.pins,
  }
  const popup: PinPopupBackend = {
    getPinDetails: vi.fn(async () => ({ pin: details(), error: null })),
    getPinOwnerInfo: vi.fn(async () => ({
      info: options.info === undefined ? { ownerUsername: 'FiskareJohan', design: FLOTET_V1, isOwn: false } : options.info,
      error: null,
    })),
    getPrivateNote: vi.fn(async () => ({ note: 'secret spot', error: null })),
    deletePin: vi.fn(async () => ({ error: null })),
    savePinEdit: vi.fn(async () => ({ imageIds: [], error: null })),
    listEditPhotos: vi.fn(async () => ({ slots: [], error: null })),
    ...options.popup,
  }
  const images: PinImagesBackend = {
    requestUpload: vi.fn(),
    uploadRaw: vi.fn(),
    processUpload: vi.fn(),
    listPinImages: vi.fn(async () => ({ slots: [], error: null })),
    getImageUrls: vi.fn(async () => ({ urls: {}, error: null })),
    ...options.images,
  }
  const species = fakeSpeciesBackend({ listPinSpecies: vi.fn(async () => ({ species: [PIKE, PERCH], error: null })), ...options.species })
  render(
    <AuthProvider backend={auth}>
      <OwnPinsProvider backend={pins}>
        <SpeciesContext.Provider value={species}>
          <PinImagesContext.Provider value={images}>
            <ModerationContext.Provider value={{ api: options.reports ?? null, access:null, refresh:()=>{} }}>
            <PinPopupProvider backend={popup}>
              <Opener personalListOpen={options.own !== undefined} />
            </PinPopupProvider>
            </ModerationContext.Provider>
          </PinImagesContext.Provider>
        </SpeciesContext.Provider>
      </OwnPinsProvider>
    </AuthProvider>,
  )
  return { popup, images, species, listOwnPins, pins }
}

async function open() {
  fireEvent.click(await screen.findByText('open-popup'))
  return screen.findByRole('dialog', { name: /Storsjöviken|Fishing spot/ })
}

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  resetFakeWebGL()
})
afterEach(() => {
  resetFakeWebGL()
  vi.restoreAllMocks()
})

describe('pin popup permissions (hook)', () => {
  it('owner: sees the private notes, the bin and the pencil; no visibility button in the popup', async () => {
    const { popup } = setup({
      own: [ownPin()],
      info: { ownerUsername: 'Ann', design: FLOTET_V1, isOwn: true },
    })
    await open()
    expect(await screen.findByText('secret spot')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Delete fishing spot' })).toBeTruthy()
    expect(await screen.findByRole('button', { name: 'Edit fishing spot' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Make (public|private)/ })).toBeNull()
    expect(popup.getPrivateNote).toHaveBeenCalledWith('p1')
  })

  it('opens an owner pin from the map with the server ownership check and no personal collection download', async () => {
    const { listOwnPins } = setup({ info: {ownerUsername: 'Ann', design: FLOTET_V1, isOwn: true} })
    await open()
    expect(await screen.findByRole('button', { name: 'Edit fishing spot' })).toBeTruthy()
    expect(screen.getByText('secret spot')).toBeTruthy()
    expect(listOwnPins).not.toHaveBeenCalled()
  })

  it('non-owner: no note request, no note, no bin, no visibility control, creator as plain text, no favourite count', async () => {
    const { popup } = setup()
    await open()
    expect(await screen.findByText('FiskareJohan')).toBeTruthy()
    expect(popup.getPrivateNote).not.toHaveBeenCalled()
    expect(screen.queryByText('secret spot')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Delete fishing spot' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Edit fishing spot' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Private notes' })).toBeNull()
    expect(screen.queryByRole('button', { name: /favourites/ })).toBeNull()
    expect(screen.queryByLabelText(/favourites$/)).toBeNull()
  })

  it('shows a message when the pin cannot be loaded', async () => {
    setup({ popup: { getPinDetails: vi.fn(async () => ({ pin: null, error: { code: 'x' } })) } })
    fireEvent.click(await screen.findByText('open-popup'))
    expect((await screen.findByRole('alert')).textContent).toContain("couldn't be loaded")
  })

  it('ignores a late answer after the popup was closed and reopened for the same pin', async () => {
    let resolveFirst: (v: { pin: PinDetails; error: null }) => void = () => {}
    const getPinDetails = vi
      .fn()
      .mockImplementationOnce(() => new Promise((resolve) => (resolveFirst = resolve)))
      .mockResolvedValue({ pin: details({ name: 'Second' }), error: null })
    setup({ popup: { getPinDetails } })
    fireEvent.click(await screen.findByText('open-popup'))
    await waitFor(() => expect(getPinDetails).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    fireEvent.click(screen.getByText('open-popup'))
    expect(await screen.findByText('Second')).toBeTruthy()
    await act(async () => resolveFirst({ pin: details({ name: 'First' }), error: null }))
    expect(screen.queryByText('First')).toBeNull()
    expect(screen.getByText('Second')).toBeTruthy()
  })
})

describe('pin popup actions', () => {
  const ownerSetup = (extra: Options = {}) =>
    setup({ own: [ownPin()], info: { ownerUsername: 'Ann', design: FLOTET_V1, isOwn: true }, ...extra })

  it('opens and edits a saved spot without looking up the device or offering to move it', async () => {
    const getCurrentPosition = vi.fn()
    const watchPosition = vi.fn()
    const original = Object.getOwnPropertyDescriptor(navigator, 'geolocation')
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition, watchPosition } })
    try {
      ownerSetup()
      await open()
      fireEvent.click(await screen.findByRole('button', { name: 'Edit fishing spot' }))
      expect(await screen.findByLabelText('Place name')).toBeTruthy()
      expect(screen.queryByRole('button', { name: /Use My Location|Adjust on map/i })).toBeNull()
      expect(screen.queryByRole('spinbutton')).toBeNull()
      expect(getCurrentPosition).not.toHaveBeenCalled()
      expect(watchPosition).not.toHaveBeenCalled()
    } finally {
      if (original) Object.defineProperty(navigator, 'geolocation', original)
      else Reflect.deleteProperty(navigator, 'geolocation')
    }
  })

  it('delete: confirm text, then delete_own_pin once, own pins reloaded, popup closed', async () => {
    const user = userEvent.setup()
    const { popup, listOwnPins } = ownerSetup()
    await open()
    await user.click(await screen.findByRole('button', { name: 'Delete fishing spot' }))
    expect(screen.getByRole('alertdialog').textContent).toContain(DELETE_CONFIRM_TEXT)
    expect(popup.deletePin).not.toHaveBeenCalled()
    const before = listOwnPins.mock.calls.length
    await user.click(screen.getByRole('button', { name: 'Delete permanently' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(popup.deletePin).toHaveBeenCalledTimes(1)
    expect(popup.deletePin).toHaveBeenCalledWith('p1')
    await waitFor(() => expect(listOwnPins.mock.calls.length).toBeGreaterThan(before))
  })

  it('cancel does nothing; a failing delete shows a mapped message and keeps the popup', async () => {
    const user = userEvent.setup()
    const deletePin = vi.fn(async () => ({ error: { code: 'FK099', message: 'not_owner' } }))
    ownerSetup({ popup: { deletePin } })
    await open()
    await user.click(await screen.findByRole('button', { name: 'Delete fishing spot' }))
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(deletePin).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Delete fishing spot' }))
    await user.click(screen.getByRole('button', { name: 'Delete permanently' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Only the owner')
    expect(screen.getByRole('alertdialog')).toBeTruthy()
  })

  it('fish card opens the species view in the same panel and Back restores the pin view', async () => {
    const user = userEvent.setup()
    setup()
    await open()
    await user.click(await screen.findByRole('button', { name: 'Northern pike' }))
    expect(await screen.findByText('Esox lucius')).toBeTruthy()
    expect(screen.queryByText('A nice bay.')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Back to fishing spot' }))
    expect(screen.getByText('A nice bay.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Northern pike' })).toBeTruthy()
  })

  it('opens a published article from the fishing spot and restores keyboard focus to its original fish card', async () => {
    const user = userEvent.setup()
    setup({ species: { catalogue: sampleReader } })
    await open()
    await user.click(await screen.findByRole('button', { name: 'Northern pike' }))
    // The compact view comes first; the full Compendium only opens from its button.
    expect(screen.queryByText('Description for gadda')).toBeNull()
    await user.click(await screen.findByRole('button', { name: 'View in Fish Compendium' }))
    expect(await screen.findByText('Description for gadda')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: /Previous/ }))
    expect(await screen.findByText('Description for torsk')).toBeTruthy()
    await user.keyboard('{Escape}') // Compendium -> compact view
    expect(screen.queryByRole('dialog', { name: 'Fish Compendium' })).toBeNull()
    await user.keyboard('{Escape}') // compact view -> pin panel
    expect(screen.getByText('A nice bay.')).toBeTruthy()
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Northern pike' })))
  })

  it('compact view: View in Fish Compendium opens that species, Back keeps the same pin panel', async () => {
    const user = userEvent.setup()
    setup({ species: { catalogue: sampleReader } })
    await open()
    const panel = screen.getByRole('dialog', { name: /Storsjöviken/ })
    await user.click(await screen.findByRole('button', { name: 'Northern pike' }))
    expect(screen.queryByRole('dialog', { name: 'Fish Compendium' })).toBeNull()
    await user.click(await screen.findByRole('button', { name: 'View in Fish Compendium' }))
    expect(await screen.findByRole('article', { name: 'Northern Pike' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Back to species' }))
    expect(screen.queryByRole('dialog', { name: 'Fish Compendium' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Back to fishing spot' }))
    expect(screen.getByRole('dialog', { name: /Storsjöviken/ })).toBe(panel)
    expect(screen.getByText('A nice bay.')).toBeTruthy()
  })

  it('compact view of a species without a published profile has no Compendium link', async () => {
    const user = userEvent.setup()
    setup({ species: { catalogue: sampleReader } })
    await open()
    await user.click(await screen.findByRole('button', { name: 'European perch' }))
    expect(await screen.findByText('A full profile has not been published yet.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'View in Fish Compendium' })).toBeNull()
  })

  const imageSetup = (count: number) => {
    const ids = Array.from({ length: count }, (_, i) => `i${i + 1}`)
    const slots = ids.map((imageId, sortOrder) => ({ imageId, sortOrder, state: 'active' as const }))
    const urls = Object.fromEntries(ids.map((id) => [id, `https://x/${id}`]))
    return setup({
      images: {
        listPinImages: vi.fn(async () => ({ slots, error: null })),
        getImageUrls: vi.fn(async () => ({ urls, error: null })),
      },
    })
  }

  it('shows at most three thumbnails; View gallery shows ALL images in a grid; selecting enlarges; Escape steps back', async () => {
    const user = userEvent.setup()
    const { images } = imageSetup(5)
    await open()
    await user.click(await screen.findByRole('button', { name: 'View gallery' }))
    expect(screen.getAllByRole('button', { name: /^Open photo/ })).toHaveLength(3)
    const viewer = screen.getByRole('dialog', { name: 'Photos' })
    expect(within(viewer).getAllByRole('button', { name: /^Enlarge photo/ })).toHaveLength(5)
    await user.click(within(viewer).getByRole('button', { name: 'Enlarge photo 2' }))
    expect(within(viewer).getByText('2 / 5')).toBeTruthy()
    await user.click(within(viewer).getByRole('button', { name: 'Next' }))
    expect(within(viewer).getByText('3 / 5')).toBeTruthy()
    expect(images.getImageUrls).toHaveBeenCalledTimes(1)
    await user.keyboard('{Escape}') // enlarged -> grid
    expect(within(screen.getByRole('dialog', { name: 'Photos' })).getAllByRole('button', { name: /^Enlarge photo/ })).toHaveLength(5)
    await user.keyboard('{Escape}') // grid -> closed
    expect(screen.queryByRole('dialog', { name: 'Photos' })).toBeNull()
    expect(screen.getByRole('dialog', { name: /Storsjöviken/ })).toBeTruthy()
  })

  it('a thumbnail opens that image enlarged', async () => {
    const user = userEvent.setup()
    imageSetup(3)
    await open()
    await user.click(await screen.findByRole('button', { name: 'Open photo 2' }))
    expect(within(screen.getByRole('dialog', { name: 'Photos' })).getByText('2 / 3')).toBeTruthy()
  })

  it('Escape closes the popup and disposes the 3D pin (one WebGL context)', async () => {
    const user = userEvent.setup()
    setup()
    await open()
    await waitFor(() => expect(fakeWebGL.instances).toHaveLength(1))
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(fakeWebGL.instances[0].dispose).toHaveBeenCalled()
    expect(fakeWebGL.instances).toHaveLength(1)
  })
})


describe('pin popup edit dialog', () => {
  const dialogName = 'Edit fishing spot'
  const ownerSetup = (extra: Options = {}) =>
    setup({
      own: [ownPin({ visibility: 'private' })],
      info: { ownerUsername: 'Ann', design: FLOTET_V1, isOwn: true },
      ...extra,
      popup: { getPinDetails: vi.fn(async () => ({ pin: details({ visibility: 'private' }), error: null })), ...extra.popup },
    })
  async function openEdit(user: ReturnType<typeof userEvent.setup>) {
    await open()
    await user.click(await screen.findByRole('button', { name: dialogName }))
    return within(await screen.findByRole('dialog', { name: dialogName }))
  }

  it('the pencil opens a dialog with the current values', async () => {
    const user = userEvent.setup()
    ownerSetup()
    const dialog = await openEdit(user)
    expect((dialog.getByLabelText('Place name') as HTMLInputElement).value).toBe('Storsjöviken')
    expect((dialog.getByLabelText('Description') as HTMLTextAreaElement).value).toBe('A nice bay.')
    expect((dialog.getByLabelText('Private notes') as HTMLTextAreaElement).value).toBe('secret spot')
    expect(await dialog.findByText('Northern pike')).toBeTruthy()
    expect((dialog.getByLabelText('No') as HTMLInputElement).checked).toBe(true)
    expect((dialog.getByLabelText('Private') as HTMLInputElement).checked).toBe(true)
  })

  it('sends changed fields and target visibility in one call, shows the publication notice, then reloads', async () => {
    const user = userEvent.setup()
    const { popup, pins, listOwnPins } = ownerSetup()
    const dialog = await openEdit(user)
    await dialog.findByText('Northern pike')
    const reloadsBefore = listOwnPins.mock.calls.length
    const detailsBefore = (popup.getPinDetails as ReturnType<typeof vi.fn>).mock.calls.length
    await user.clear(dialog.getByLabelText('Place name'))
    await user.type(dialog.getByLabelText('Place name'), 'New name')
    await user.clear(dialog.getByLabelText('Private notes'))
    await user.type(dialog.getByLabelText('Private notes'), 'new note')
    await user.click(dialog.getByRole('button', { name: 'Remove Northern pike' }))
    expect(dialog.queryByText(PUBLICATION_NOTICE)).toBeNull()
    await user.click(dialog.getByLabelText('Public'))
    expect(dialog.getByText(PUBLICATION_NOTICE)).toBeTruthy()
    expect(dialog.getByText(/including guests.*exact coordinates/)).toBeTruthy()
    await user.click(dialog.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: dialogName })).toBeNull())
    expect(popup.savePinEdit).toHaveBeenCalledExactlyOnceWith('p1', expect.objectContaining({
      expectedUpdatedAt: '2026-11-26T10:00:00.123456Z', visibility: 'public',
      changes: { name: 'New name', note: 'new note', species: [1] },
    }))
    expect(pins.setPinVisibility).not.toHaveBeenCalled()
    await waitFor(() => expect((popup.getPinDetails as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(detailsBefore))
    expect(listOwnPins.mock.calls.length).toBeGreaterThan(reloadsBefore)
  })

  it.each([
    { before: null, after: 'Club office', expected: 'Club office', copy: false },
    { before: 'Old rules', after: 'New rules', expected: 'New rules', copy: false },
    { before: 'Old rules', after: ' ', expected: null, copy: false },
    { before: 'Saved rules', after: 'My copy', expected: 'My copy', copy: true },
  ])('loads and atomically saves permit information $before → $expected', async ({before,after,expected,copy}) => {
    const user = userEvent.setup()
    const pinType = copy ? 'favorite' : 'normal'
    const pin = details({visibility:'private', pinType, permitInfo:before})
    const {popup} = ownerSetup({own:[ownPin({visibility:'private', pinType})],
      popup:{getPinDetails:vi.fn(async () => ({pin, error:null}))}})
    const dialog = await openEdit(user)
    const field = dialog.getByLabelText<HTMLTextAreaElement>('Fishing permit information (optional)')
    expect(field.value).toBe(before ?? '')
    if (copy) expect(dialog.queryByLabelText('Public')).toBeNull()
    fireEvent.change(field,{target:{value:after}})
    await user.click(dialog.getByRole('button', {name:'Save changes'}))
    await waitFor(() => expect(popup.savePinEdit).toHaveBeenCalledExactlyOnceWith('p1',
      expect.objectContaining({ visibility:'private', changes:{permit_info:expected} })))
  })

  it('an unchanged part is not saved; an emptied note deletes the row', async () => {
    const user = userEvent.setup()
    const { popup, pins } = ownerSetup()
    const dialog = await openEdit(user)
    await dialog.findByText('Northern pike')
    expect((dialog.getByRole('button', { name: 'Save changes' }) as HTMLButtonElement).disabled).toBe(true)
    await user.clear(dialog.getByLabelText('Private notes'))
    await user.click(dialog.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: dialogName })).toBeNull())
    expect(popup.savePinEdit).toHaveBeenCalledExactlyOnceWith('p1', expect.objectContaining({ changes: { note: null } }))
    expect(pins.setPinVisibility).not.toHaveBeenCalled()
  })

  it('keeps a public-to-private draft on an ambiguous reply and retries the identical atomic edit', async () => {
    const user = userEvent.setup()
    const savePinEdit = vi.fn<PinPopupBackend['savePinEdit']>()
      .mockRejectedValueOnce(new Error('connection lost'))
      .mockResolvedValue({ imageIds: [], error: null })
    const { pins, images, listOwnPins } = setup({ own: [ownPin()], popup: { savePinEdit } })
    const dialog = await openEdit(user)
    const loads = listOwnPins.mock.calls.length
    await user.click(dialog.getByLabelText('Private'))
    await user.type(dialog.getByLabelText('Description'), ' private draft')
    await user.type(dialog.getByLabelText('Private notes'), '!')
    await user.click(dialog.getByRole('button', { name: 'Save changes' }))
    expect(await dialog.findByText(/Could not confirm the save/)).toBeTruthy()
    expect(dialog.queryByText(/Spot saved as private/)).toBeNull()
    expect(listOwnPins.mock.calls.length).toBe(loads)
    expect(images.requestUpload).not.toHaveBeenCalled()
    await user.click(dialog.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: dialogName })).toBeNull())
    expect(savePinEdit.mock.calls[1]).toEqual(savePinEdit.mock.calls[0])
    expect(savePinEdit.mock.calls[0][1]).toMatchObject({ visibility: 'private',
      changes: { description: 'A nice bay. private draft', note: 'secret spot!' } })
    expect(pins.setPinVisibility).not.toHaveBeenCalled()
  })

  it('shows the restricted-area message when publication is refused', async () => {
    const user = userEvent.setup()
    ownerSetup({ popup: { savePinEdit: vi.fn(async () => ({ imageIds: null, error: { code: 'FK003', message: 'restricted_area' } })) } })
    const dialog = await openEdit(user)
    await user.click(dialog.getByLabelText('Public'))
    await user.click(dialog.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(dialog.getByRole('alert').textContent).toMatch(/restricted area/))
  })

  it('reloads the real popup gallery immediately after a single confirmed reference removal', async () => {
    const user = userEvent.setup()
    let ids = ['keep', 'remove']
    const slots = () => ids.map((imageId, sortOrder) => ({ imageId, sortOrder, state: 'active' as const }))
    const { popup } = ownerSetup({ popup: {
      listEditPhotos: vi.fn(async () => ({ slots: slots(), error: null })),
      savePinEdit: vi.fn<PinPopupBackend['savePinEdit']>(async (_pin, edit) => { ids = ids.filter(id => !edit.removeImages.includes(id)); return { imageIds: [], error: null } }),
    }, images: {
      listPinImages: vi.fn(async () => ({ slots: slots(), error: null })),
      getImageUrls: vi.fn<PinImagesBackend['getImageUrls']>(async ids => ({ urls: Object.fromEntries(ids.map(id => [id, '/photo/' + id])), error: null })),
    } })
    const dialog = await openEdit(user)
    await user.click(await dialog.findByRole('button', { name: 'Remove saved photo 2' }))
    await user.click(dialog.getByRole('button', { name: 'Confirm removal' }))
    await user.click(dialog.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(document.querySelector('img[src="/photo/keep"]')).toBeTruthy())
    expect(document.querySelector('img[src="/photo/remove"]')).toBeNull()
    expect(screen.getByRole('dialog', { name: /Storsjöviken/ })).toBeTruthy()
    expect(popup.deletePin).not.toHaveBeenCalled()
  })

  it('Cancel closes a clean dialog; a dirty one asks first, Keep editing stays, Discard saves nothing', async () => {
    const user = userEvent.setup()
    const { popup } = ownerSetup()
    let dialog = await openEdit(user)
    await user.click(dialog.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog', { name: dialogName })).toBeNull()
    dialog = await openEdit(user)
    await user.type(dialog.getByLabelText('Place name'), 'x')
    await user.click(dialog.getByRole('button', { name: 'Cancel' }))
    expect(dialog.getByRole('alertdialog').textContent).toContain('Discard your changes?')
    await user.click(dialog.getByRole('button', { name: 'Keep editing' }))
    expect(screen.getByRole('dialog', { name: dialogName })).toBeTruthy()
    await user.keyboard('{Escape}')
    expect(dialog.getByRole('alertdialog')).toBeTruthy()
    await user.click(dialog.getByRole('button', { name: 'Discard' }))
    expect(screen.queryByRole('dialog', { name: dialogName })).toBeNull()
    expect(screen.getByRole('dialog', { name: /Storsjöviken/ })).toBeTruthy()
    expect(popup.savePinEdit).not.toHaveBeenCalled()
  })

  it('a favourite copy has no visibility part and says that only the copy changes', async () => {
    const user = userEvent.setup()
    const { popup, pins } = setup({
      own: [ownPin({ pinType: 'favorite', visibility: 'private' })],
      info: { ownerUsername: null, design: FLOTET_V1, isOwn: true },
      popup: { getPinDetails: vi.fn(async () => ({ pin: details({ pinType: 'favorite', visibility: 'private' }), error: null })) },
    })
    const dialog = await openEdit(user)
    expect(dialog.queryByLabelText('Public')).toBeNull()
    expect(dialog.getByText(/saved copy/)).toBeTruthy()
    await user.type(dialog.getByLabelText('Place name'), '!')
    await user.click(dialog.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(popup.savePinEdit).toHaveBeenCalledWith('p1', expect.objectContaining({ changes: { name: 'Storsjöviken!' }, visibility: 'private' })))
    expect(pins.setPinVisibility).not.toHaveBeenCalled()
  })
})

describe('PinPopupView', () => {
  const base: PinPopupViewProps = {
    status: 'ready',
    message: null,
    name: 'Spot',
    description: null,
    permitRequired: 'unknown',
    permitInfo: null,
    visibility: 'public',
    pinType: 'normal',
    creatorName: 'Someone',
    design: FLOTET_V1,
    favouriteCount: null,
    images: [],
    species: [],
    canSeeNotes: false,
    note: 'hidden note',
    canDelete: false,
    editDialog: null,
    onClose: vi.fn(),
    onOpenSpecies: vi.fn(),
    onOpenGallery: vi.fn(),
    speciesView: null,
    galleryOpen: false,
    galleryIndex: null,
    onGalleryIndexChange: vi.fn(),
    onGalleryBack: vi.fn(),
    onCloseGallery: vi.fn(),
    confirmDelete: null,
  }
  const fish = [PIKE, PERCH, TROUT, CHAR, GARFISH]

  it('has the sections of the sketch: 3D pin preview, header facts, description, gallery, fish', () => {
    render(
      <PinPopupView
        {...base}
        description="Nice bay"
        images={[1, 2, 3, 4].map((n) => ({ imageId: `i${n}`, url: `https://x/${n}` }))}
        species={[PIKE]}
      />,
    )
    expect(screen.getByRole('region', { name: '3D pin preview' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Spot')
    expect(screen.getByText("Fishing permit: Don't know")).toBeTruthy()
    expect(screen.getByText('Someone').closest('p')?.textContent).toBe('Created by Someone')
    expect(within(screen.getByRole('region', { name: 'Description' })).getByText('Nice bay')).toBeTruthy()
    const gallery = screen.getByRole('region', { name: 'Image gallery' })
    expect(within(gallery).getAllByRole('button', { name: /^Open photo/ })).toHaveLength(3)
    expect(within(gallery).getByRole('button', { name: 'View gallery' })).toBeTruthy()
    expect(within(screen.getByRole('region', { name: 'Fish species' })).getByRole('button', { name: 'Northern pike' })).toBeTruthy()
  })

  it('shows "No description." quietly when empty, and no gallery section without images', () => {
    render(<PinPopupView {...base} />)
    expect(within(screen.getByRole('region', { name: 'Description' })).getByText('No description.')).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Image gallery' })).toBeNull()
  })

  it('renders the notes box only with canSeeNotes, separate from the description', () => {
    const { unmount } = render(<PinPopupView {...base} description="public text" />)
    expect(screen.queryByRole('region', { name: 'Private notes' })).toBeNull()
    expect(screen.queryByText('hidden note')).toBeNull()
    unmount()
    render(<PinPopupView {...base} description="public text" canSeeNotes />)
    const description = screen.getByRole('region', { name: 'Description' })
    const notes = screen.getByRole('region', { name: 'Private notes' })
    expect(description).not.toBe(notes)
    expect(description.contains(notes)).toBe(false)
    expect(within(notes).getByText('hidden note')).toBeTruthy()
    expect(within(description).queryByText('hidden note')).toBeNull()
    expect(within(notes).queryByText('public text')).toBeNull()
    expect(notes.className).toContain('pin-popup__box--notes')
  })

  it('renders owner controls only with their handlers; the pencil only with onEdit', () => {
    const { unmount } = render(<PinPopupView {...base} onDelete={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'Delete fishing spot' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Edit fishing spot' })).toBeNull()
    unmount()
    render(<PinPopupView {...base} canDelete onDelete={vi.fn()} onEdit={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Delete fishing spot' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Edit fishing spot' })).toBeTruthy()
  })

  it('renders permit rules as literal text and omits the section when blank', () => {
    const rules = '<b>Club card</b> & visitor pass.\n' + 'å'.repeat(460)
    const view = render(<PinPopupView {...base} permitRequired="yes" permitInfo={rules} />)
    const section = screen.getByRole('region', {name:'Fishing permit information'})
    expect(section.querySelector('p')?.textContent).toBe(rules)
    expect(section.querySelector('b')).toBeNull()
    expect(screen.getByText('Fishing permit: Yes')).toBeTruthy()
    for (const empty of [null, '', '  \n ']) {
      view.rerender(<PinPopupView {...base} permitRequired="no" permitInfo={empty} />)
      expect(screen.queryByRole('region', {name:'Fishing permit information'})).toBeNull()
      expect(screen.getByText('Fishing permit: No')).toBeTruthy()
    }
  })

  it('the favourite slot exists only with a number on a public pin (no fake heart)', () => {
    const { unmount } = render(<PinPopupView {...base} />)
    expect(screen.queryByText('♥')).toBeNull()
    unmount()
    const second = render(<PinPopupView {...base} visibility="private" favouriteCount={4} />)
    expect(screen.queryByLabelText('4 favourites')).toBeNull()
    second.unmount()
    render(<PinPopupView {...base} favouriteCount={4} />)
    expect(screen.getByLabelText('4 favourites')).toBeTruthy()
  })

  it('fish row: three cards do not scroll, more than three make a horizontal scroll container', () => {
    const { unmount } = render(<PinPopupView {...base} species={fish.slice(0, 3)} />)
    expect(screen.getByRole('list', { name: 'Fish species' }).getAttribute('data-scrollable')).toBe('false')
    unmount()
    render(<PinPopupView {...base} species={fish} />)
    const row = screen.getByRole('list', { name: 'Fish species' })
    expect(row.getAttribute('data-scrollable')).toBe('true')
    expect(row.className).toContain('pin-popup__fish--scroll')
    expect(within(row).getAllByRole('button')).toHaveLength(5)
  })

  it('fish row: a click opens the card, a mouse drag scrolls without opening it', async () => {
    const onOpenSpecies = vi.fn()
    render(<PinPopupView {...base} species={fish} onOpenSpecies={onOpenSpecies} />)
    const row = screen.getByRole('list', { name: 'Fish species' })
    const card = within(row).getByRole('button', { name: 'Northern pike' })
    fireEvent.mouseDown(card, { button: 0, clientX: 200 })
    fireEvent.mouseMove(document, { clientX: 120 })
    fireEvent.mouseUp(document, { clientX: 120 })
    fireEvent.click(card)
    expect(onOpenSpecies).not.toHaveBeenCalled()
    await new Promise((resolve) => setTimeout(resolve, 5))
    fireEvent.mouseDown(card, { button: 0, clientX: 200 })
    fireEvent.mouseUp(document, { clientX: 200 })
    fireEvent.click(card)
    expect(onOpenSpecies).toHaveBeenCalledWith(PIKE.id)
  })
})


it('reports the enlarged public image through the actual popup and keeps Escape inside the report', async () => {
  const report = vi.fn(async () => {})
  setup({reports:{report} as unknown as ModerationApi, images:{
    listPinImages:vi.fn(async()=>({slots:[{imageId:'photo-id',sortOrder:0,state:'active' as const}],error:null})),
    getImageUrls:vi.fn(async()=>({urls:{'photo-id':'https://example.test/p.webp'},error:null})),
  }})
  await open()
  fireEvent.click(await screen.findByRole('button',{name:'Report'}))
  await screen.findByRole('dialog',{name:'Report fishing spot'})
  fireEvent.keyDown(document,{key:'Escape'})
  expect(screen.queryByRole('dialog',{name:'Report fishing spot'})).toBeNull()
  fireEvent.click(await screen.findByRole('button',{name:'Open photo 1'}))
  fireEvent.click(await screen.findByRole('button',{name:'Report photo'}))
  fireEvent.click(screen.getByRole('button',{name:'Send report'}))
  await screen.findByText('Thank you. Your report has been submitted.')
  expect(report).toHaveBeenCalledWith('p1','photo-id','illegal','',false,expect.any(AbortSignal))
})

it('private pins and saved copies have no report entry', async () => {
  setup({reports:{} as ModerationApi, own:[ownPin({visibility:'private',pinType:'favorite'})],
    popup:{getPinDetails:vi.fn(async()=>({pin:details({visibility:'private',pinType:'favorite'}),error:null}))}})
  await open()
  expect(screen.queryByRole('button',{name:'Report'})).toBeNull()
})
