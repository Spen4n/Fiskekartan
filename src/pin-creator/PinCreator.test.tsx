import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AuthPanel from '../auth/AuthPanel'
import AuthProvider from '../auth/AuthProvider'
import { useAuth } from '../auth/AuthContext'
import { LANDSCAPE_PHONE_QUERY } from '../hooks/useIsLandscapePhone'
import { MOBILE_QUERY } from '../hooks/useIsMobile'
import { FLOTET_V1 } from '../pin-design/defaults'
import type { PinDesign } from '../pin-design/types'
import type { AuthBackend, AuthUser, PinDesignBackend } from '../supabase/backend'
import { fakeWebGL, resetFakeWebGL } from '../test/fakeWebGL'
import OwnDesignProvider from './OwnDesignProvider'
import PinCreator from './PinCreator'

vi.mock('three', async (importOriginal) =>
  (await import('../test/fakeWebGL')).withFakeWebGL(await importOriginal<object>()),
)

const ANN: AuthUser = { id: 'ann', email: 'ann@example.test' }

function authBackend(): AuthBackend {
  return {
    getSession: vi.fn(async () => ANN),
    onAuthStateChange: vi.fn(() => () => {}),
    signUp: vi.fn(async () => ({ error: null, signedIn: false })),
    signIn: vi.fn(async () => ({ error: null })),
    signOut: vi.fn(async () => ({ error: null })),
    loadOwnUsername: vi.fn(async () => 'Ann_Angler'),
  }
}

function designBackend(overrides: Partial<PinDesignBackend> = {}): PinDesignBackend {
  return {
    getOwnDesign: vi.fn(async () => ({ design: FLOTET_V1 as unknown, error: null })),
    saveOwnDesign: vi.fn(async () => ({ error: null })),
    ...overrides,
  }
}

/** Renders its children once the sign-in is known, like the real app where the creator opens only when signed in. */
function SignedIn({ children }: { children: ReactNode }) {
  return useAuth().status === 'signed-in' ? <>{children}</> : null
}

async function setup(backend = designBackend(), onClose = vi.fn()) {
  const user = userEvent.setup()
  render(
    <AuthProvider backend={authBackend()}>
      <OwnDesignProvider backend={backend}>
        <SignedIn>
          <PinCreator onClose={onClose} />
        </SignedIn>
      </OwnDesignProvider>
    </AuthProvider>,
  )
  await screen.findByRole('button', { name: 'Add layer' })
  return { user, backend, onClose }
}

const save = () => screen.getByRole('button', { name: /Save pin design|Saving/ })
const layerButtons = () =>
  within(screen.getByRole('list', { name: 'Layers, top to bottom' })).getAllByRole('button', { pressed: undefined })

const header = (title: string) =>
  screen.getAllByRole('button').find((b) => b.classList.contains('pin-creator__accordion-header') && b.querySelector('.pin-creator__accordion-title')?.textContent === title)!
const openGroup = async (user: ReturnType<typeof userEvent.setup>, title: string) => {
  if (header(title).getAttribute('aria-expanded') !== 'true') await user.click(header(title))
}
const expandedTitles = () =>
  screen.getAllByRole('button', { expanded: true }).map((b) => b.querySelector('.pin-creator__accordion-title')?.textContent)

beforeEach(() => resetFakeWebGL())
afterEach(() => resetFakeWebGL())

describe('PinCreator editor', () => {
  it('offers nine shapes, 48 palette colours, three sizes, three gaps, X and Y rotation and no Z', async () => {
    const { user } = await setup()
    const shapes = ['Sphere', 'Cube', 'Cone', 'Cylinder', 'Pyramid', 'Torus', 'Capsule', 'Octahedron', 'Heart']
    for (const name of shapes) expect(screen.getByRole('button', { name })).toBeTruthy()
    await openGroup(user, 'Colour')
    expect(screen.getAllByRole('button', { name: /^Colour \d+, #/ })).toHaveLength(48)
    expect(screen.getByRole('button', { name: 'Colour 0, #FFFFFF' })).toBeTruthy()
    await openGroup(user, 'Size')
    for (const size of ['Small', 'Medium', 'Large']) expect(screen.getByRole('button', { name: `Size ${size}` })).toBeTruthy()
    await openGroup(user, 'Gap above')
    for (const gap of ['None', 'Small', 'Large']) expect(screen.getByRole('button', { name: `Gap above ${gap}` })).toBeTruthy()
    for (const axis of ['X', 'Y']) {
      await openGroup(user, `Rotation ${axis}`)
      const range = screen.getByLabelText(`Rotation ${axis}`) as HTMLInputElement
      expect([range.min, range.max, range.step]).toEqual(['0', '345', '15'])
    }
    expect(screen.queryByLabelText(/Rotation Z/i)).toBeNull()
  })

  it('starts with the saved design, clean, with Save disabled', async () => {
    await setup()
    expect((save() as HTMLButtonElement).disabled).toBe(true)
    expect(screen.queryByText('Unsaved changes')).toBeNull()
    expect(screen.getByText('Layer 3 (top): Cylinder, Small')).toBeTruthy()
  })

  it('enforces at most 3 and at least 1 layer', async () => {
    const { user } = await setup()
    expect((screen.getByRole('button', { name: 'Add layer' }) as HTMLButtonElement).disabled).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Remove layer 3' }))
    await user.click(screen.getByRole('button', { name: 'Remove layer 2' }))
    expect((screen.getByRole('button', { name: 'Remove layer 1' }) as HTMLButtonElement).disabled).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Add layer' }))
    await user.click(screen.getByRole('button', { name: 'Add layer' }))
    expect((screen.getByRole('button', { name: 'Add layer' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText('Layer 3 (top): Sphere, Medium')).toBeTruthy()
  })

  it('has no move up or move down buttons on layer rows', async () => {
    await setup()
    expect(screen.queryByRole('button', { name: /Move layer/ })).toBeNull()
  })
  it('steps rotation in 15 degrees and wraps', async () => {
    const { user } = await setup()
    // The bottom layer (cone, rotX 180) is selected first.
    await openGroup(user, 'Rotation X')
    await user.click(screen.getByRole('button', { name: 'Rotation X plus 15 degrees' }))
    expect(within(screen.getByRole('region', { name: /^Rotation X/ })).getByText('195°')).toBeTruthy()
    await openGroup(user, 'Rotation Y')
    const y = screen.getByLabelText('Rotation Y')
    await user.click(screen.getByRole('button', { name: 'Rotation Y minus 15 degrees' }))
    expect((y as HTMLInputElement).value).toBe('345')
  })

  it('Reset to default restores Flötet as an unsaved draft', async () => {
    const saved: PinDesign = { ...FLOTET_V1, shapes: [{ shape: 'heart', color: 1, size: 'L', rotX: 0, rotY: 0, gapAbove: 2 }] }
    const { user, backend } = await setup(designBackend({ getOwnDesign: vi.fn(async () => ({ design: saved, error: null })) }))
    expect((save() as HTMLButtonElement).disabled).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Reset to default' }))
    expect(screen.getByText('Unsaved changes')).toBeTruthy()
    expect(screen.getByText('Layer 3 (top): Cylinder, Small')).toBeTruthy()
    expect(backend.saveOwnDesign).not.toHaveBeenCalled()
    expect((save() as HTMLButtonElement).disabled).toBe(false)
  })

  it('saves the validated design, shows the success message and goes clean', async () => {
    const { user, backend } = await setup()
    await user.click(screen.getByRole('button', { name: 'Heart' }))
    await openGroup(user, 'Colour')
    await user.click(screen.getByRole('button', { name: 'Colour 47, #FBCFE8' }))
    await user.click(save())
    await screen.findByText('Pin design saved.')
    const sent = (backend.saveOwnDesign as ReturnType<typeof vi.fn>).mock.calls[0][0] as PinDesign
    expect(sent.shapes[0]).toMatchObject({ shape: 'heart', color: 47 })
    expect(sent.shapes).toHaveLength(3)
    expect((save() as HTMLButtonElement).disabled).toBe(true)
  })

  it('shows a clear message when the database rejects the design and stays dirty', async () => {
    const { user } = await setup(designBackend({ saveOwnDesign: vi.fn(async () => ({ error: { code: '23514' } })) }))
    await user.click(screen.getByRole('button', { name: 'Cube' }))
    await user.click(save())
    expect((await screen.findByRole('alert')).textContent).toMatch(/database rejected this pin design/)
    expect(screen.getByText('Unsaved changes')).toBeTruthy()
    expect((save() as HTMLButtonElement).disabled).toBe(false)
  })

  it('closes at once when clean', async () => {
    const { user, onClose } = await setup()
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('asks before discarding; Keep editing and Escape cancel; Discard closes without saving', async () => {
    const { user, backend, onClose } = await setup()
    await user.click(screen.getByRole('button', { name: 'Cube' }))
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.getByRole('alertdialog').textContent).toContain('Discard changes?')
    expect(onClose).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Keep editing' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    await user.keyboard('{Escape}')
    expect(screen.getByRole('alertdialog')).toBeTruthy()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Close' }))
    await user.click(screen.getByRole('button', { name: 'Discard' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(backend.saveOwnDesign).not.toHaveBeenCalled()
  })

  it('marks the selected layer in the list', async () => {
    const { user } = await setup()
    const buttons = layerButtons().filter((b) => b.getAttribute('aria-pressed') !== null)
    expect(buttons.filter((b) => b.getAttribute('aria-pressed') === 'true')).toHaveLength(1)
    await user.click(screen.getByText('Layer 3 (top): Cylinder, Small'))
    expect(screen.getByRole('button', { name: /Layer 3/ }).getAttribute('aria-pressed')).toBe('true')
  })
})

describe('PinCreator accordion', () => {
  it('opens Shape by default and keeps only one group open', async () => {
    const { user } = await setup()
    expect(expandedTitles()).toEqual(['Shape'])
    const region = header('Shape').getAttribute('aria-controls')!
    expect(document.getElementById(region)!.getAttribute('role')).toBe('region')
    await user.click(header('Colour'))
    expect(expandedTitles()).toEqual(['Colour'])
    await user.click(header('Gap above'))
    expect(expandedTitles()).toEqual(['Gap above'])
  })

  it('closes an open group when its header is clicked again, so all can be closed', async () => {
    const { user } = await setup()
    await user.click(header('Shape'))
    expect(screen.queryAllByRole('button', { expanded: true })).toHaveLength(0)
    expect(screen.queryByRole('button', { name: 'Cube' })).toBeNull()
    await user.click(header('Shape'))
    expect(screen.getByRole('button', { name: 'Cube' })).toBeTruthy()
  })

  it('does not mark the design dirty or change it when toggling', async () => {
    const { user, backend } = await setup()
    await user.click(header('Colour'))
    await user.click(header('Size'))
    await user.click(header('Size'))
    expect(screen.queryByText('Unsaved changes')).toBeNull()
    expect((save() as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText('Layer 3 (top): Cylinder, Small')).toBeTruthy()
    expect(backend.saveOwnDesign).not.toHaveBeenCalled()
  })

  it('shows the new layer values in the open group after switching layers', async () => {
    const { user } = await setup()
    await user.click(header('Size'))
    expect(screen.getByRole('button', { name: 'Size Medium' }).getAttribute('aria-pressed')).toBe('true')
    await user.click(screen.getByText('Layer 3 (top): Cylinder, Small'))
    expect(expandedTitles()).toEqual(['Size'])
    expect(screen.getByRole('button', { name: 'Size Small' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: 'Size Medium' }).getAttribute('aria-pressed')).toBe('false')
  })

  it('still edits the design from inside a group', async () => {
    const { user } = await setup()
    await user.click(header('Colour'))
    await user.click(screen.getByRole('button', { name: 'Colour 47, #FBCFE8' }))
    expect(screen.getByText('Unsaved changes')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Colour 47, #FBCFE8' }).getAttribute('aria-pressed')).toBe('true')
  })
})

describe('PinCreator preview', () => {
  it('creates a preview canvas renderer and disposes it on unmount', async () => {
    const view = render(
      <AuthProvider backend={authBackend()}>
        <OwnDesignProvider backend={designBackend()}>
          <SignedIn>
            <PinCreator onClose={() => {}} />
          </SignedIn>
        </OwnDesignProvider>
      </AuthProvider>,
    )
    await waitFor(() => expect(fakeWebGL.instances).toHaveLength(1))
    const gl = fakeWebGL.instances[0]
    expect(gl.parameters.canvas.classList.contains('pin-creator__canvas')).toBe(true)
    view.unmount()
    expect(gl.dispose).toHaveBeenCalled()
  })

  it('shows a text fallback when WebGL fails and the editor still saves', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    fakeWebGL.throwOnConstruct = new Error('no webgl')
    const { user, backend } = await setup()
    expect(await screen.findByText('3D preview unavailable')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Cube' }))
    await user.click(save())
    await screen.findByText('Pin design saved.')
    expect(backend.saveOwnDesign).toHaveBeenCalledTimes(1)
    vi.restoreAllMocks()
  })
})

describe('PinCreator mobile layout structure', () => {
  const original = window.matchMedia
  afterEach(() => {
    window.matchMedia = original
  })
  function landscapeMode() {
    window.matchMedia = ((query: string) => ({
      matches: query === LANDSCAPE_PHONE_QUERY,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia
  }

  it('keeps the preview outside the single scroll container, which holds the layers and the accordion', async () => {
    await setup()
    const scroll = document.querySelector('.pin-creator__scroll')!
    const preview = document.querySelector('.pin-creator__preview')!
    expect(scroll.contains(preview)).toBe(false)
    expect(scroll.contains(screen.getByRole('list', { name: 'Layers, top to bottom' }))).toBe(true)
    expect(scroll.contains(header('Shape'))).toBe(true)
    expect(document.querySelectorAll('.pin-creator__scroll')).toHaveLength(1)
    expect(document.querySelectorAll('canvas')).toHaveLength(1)
  })

  it('portrait keeps the header Close and a bottom Save footer', async () => {
    await setup()
    expect(document.querySelector('footer')!.contains(save())).toBe(true)
    expect(screen.queryByRole('button', { name: 'Hide toolbar' })).toBeNull()
  })

  it('landscape puts Save and Close in the toolbar and has no footer', async () => {
    landscapeMode()
    const { user, backend } = await setup()
    expect(document.querySelector('footer')).toBeNull()
    const toolbar = document.querySelector('.pin-creator__toolbar')!
    expect(toolbar.contains(save())).toBe(true)
    expect(toolbar.contains(screen.getByRole('button', { name: 'Close' }))).toBe(true)
    expect(document.querySelector('.pin-creator__scroll')!.contains(toolbar)).toBe(false)
    await user.click(screen.getByRole('button', { name: 'Cube' }))
    expect(screen.getByText('Unsaved changes')).toBeTruthy()
    await user.click(save())
    await screen.findByText('Pin design saved.')
    expect(backend.saveOwnDesign).toHaveBeenCalledTimes(1)
  })

  it('collapses and expands the toolbar without touching the design', async () => {
    landscapeMode()
    const { user, backend } = await setup()
    await user.click(screen.getByRole('button', { name: 'Cube' }))
    const toggle = screen.getByRole('button', { name: 'Hide toolbar' })
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    await user.click(toggle)
    const show = screen.getByRole('button', { name: 'Show toolbar' })
    expect(show.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Save pin design/ })).toBeNull()
    expect(screen.getByText('Unsaved changes')).toBeTruthy()
    await user.click(show)
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy()
    expect(backend.saveOwnDesign).not.toHaveBeenCalled()
  })

  it('collapsing a clean toolbar does not mark the design dirty', async () => {
    landscapeMode()
    const { user } = await setup()
    await user.click(screen.getByRole('button', { name: 'Hide toolbar' }))
    expect(screen.queryByText('Unsaved changes')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Show toolbar' }))
    expect((save() as HTMLButtonElement).disabled).toBe(true)
  })

  it('Escape while collapsed still opens the discard confirmation when dirty', async () => {
    landscapeMode()
    const { user, onClose } = await setup()
    await user.click(screen.getByRole('button', { name: 'Cube' }))
    await user.click(screen.getByRole('button', { name: 'Hide toolbar' }))
    await user.keyboard('{Escape}')
    expect(screen.getByRole('alertdialog').textContent).toContain('Discard changes?')
    expect(onClose).not.toHaveBeenCalled()
  })
})

describe('PinCreator fullscreen and preview caption', () => {
  const original = window.matchMedia
  let current: Element | null
  let request: ReturnType<typeof vi.fn>
  let exit: ReturnType<typeof vi.fn>

  function phone() {
    window.matchMedia = ((query: string) => ({
      matches: query === MOBILE_QUERY,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia
  }
  function installFullscreenApi() {
    Object.defineProperty(document, 'fullscreenEnabled', { value: true, configurable: true })
    Object.defineProperty(document, 'fullscreenElement', { get: () => current, configurable: true })
    request = vi.fn(() => Promise.resolve())
    exit = vi.fn(() => Promise.resolve())
    ;(HTMLElement.prototype as unknown as Record<string, unknown>).requestFullscreen = request
    ;(document as unknown as Record<string, unknown>).exitFullscreen = exit
  }
  function setFullscreen(el: Element | null) {
    current = el
    act(() => {
      document.dispatchEvent(new Event('fullscreenchange'))
    })
  }
  const dialog = () => screen.getByRole('dialog', { name: 'Pin Creator' })

  beforeEach(() => {
    current = null
  })
  afterEach(() => {
    window.matchMedia = original
    for (const key of ['fullscreenEnabled', 'fullscreenElement', 'exitFullscreen']) {
      delete (document as unknown as Record<string, unknown>)[key]
    }
    delete (HTMLElement.prototype as unknown as Record<string, unknown>).requestFullscreen
  })

  it('shows no fullscreen button when the API is unsupported or on desktop', async () => {
    phone()
    await setup()
    expect(screen.queryByRole('button', { name: /fullscreen/i })).toBeNull()
  })

  it('shows no fullscreen button on desktop even when the API exists', async () => {
    installFullscreenApi()
    await setup()
    expect(screen.queryByRole('button', { name: /fullscreen/i })).toBeNull()
  })

  it('requests fullscreen on the dialog and switches the label only after fullscreenchange', async () => {
    phone()
    installFullscreenApi()
    const { user } = await setup()
    await user.click(screen.getByRole('button', { name: 'Enter fullscreen' }))
    expect(request).toHaveBeenCalledWith({ navigationUI: 'hide' })
    expect(request.mock.contexts[0]).toBe(dialog())
    expect(screen.getByRole('button', { name: 'Enter fullscreen' })).toBeTruthy()
    setFullscreen(dialog())
    expect(screen.getByRole('button', { name: 'Exit fullscreen' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Exit fullscreen' }))
    expect(exit).toHaveBeenCalledTimes(1)
  })

  it('follows an exit made by the browser or system gesture', async () => {
    phone()
    installFullscreenApi()
    const { user } = await setup()
    await user.click(screen.getByRole('button', { name: 'Enter fullscreen' }))
    setFullscreen(dialog())
    setFullscreen(null)
    expect(screen.getByRole('button', { name: 'Enter fullscreen' })).toBeTruthy()
  })

  it('stays "Enter fullscreen" when the request is rejected', async () => {
    phone()
    installFullscreenApi()
    request.mockImplementation(() => Promise.reject(new Error('denied')))
    const { user } = await setup()
    await user.click(screen.getByRole('button', { name: 'Enter fullscreen' }))
    expect(await screen.findByText('Fullscreen is not available.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Enter fullscreen' })).toBeTruthy()
  })

  it('leaves fullscreen when the Pin Creator closes', async () => {
    phone()
    installFullscreenApi()
    const { user, onClose } = await setup()
    await user.click(screen.getByRole('button', { name: 'Enter fullscreen' }))
    setFullscreen(dialog())
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(exit).toHaveBeenCalled()
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('does not run the discard flow on an Escape that arrives while fullscreen', async () => {
    phone()
    installFullscreenApi()
    const { user, onClose } = await setup()
    await user.click(screen.getByRole('button', { name: 'Cube' }))
    await user.click(screen.getByRole('button', { name: 'Enter fullscreen' }))
    setFullscreen(dialog())
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
    setFullscreen(null)
    await user.keyboard('{Escape}')
    expect(screen.getByRole('alertdialog')).toBeTruthy()
  })

  it('has no rotation hint caption', async () => {
    await setup()
    expect(screen.queryByText(/Drag the preview to rotate/)).toBeNull()
    expect(document.querySelector('canvas')!.getAttribute('aria-describedby')).toBeNull()
  })
})

describe('My Profile access', () => {
  it('opens the Pin Creator from the profile panel when signed in', async () => {
    const user = userEvent.setup()
    render(
      <AuthProvider backend={authBackend()}>
        <OwnDesignProvider backend={designBackend()}>
          <AuthPanel onClose={() => {}} />
        </OwnDesignProvider>
      </AuthProvider>,
    )
    await user.click(await screen.findByRole('button', { name: 'Edit Pin Design' }))
    expect(await screen.findByRole('dialog', { name: 'Pin Creator' })).toBeTruthy()
  })
})


