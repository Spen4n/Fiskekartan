import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AuthPanel from '../auth/AuthPanel'
import AuthProvider from '../auth/AuthProvider'
import { useAuth } from '../auth/AuthContext'
import { MapContext } from '../components/MapContext'
import MobileMenu from '../components/MobileMenu'
import { MOBILE_QUERY } from '../hooks/useIsMobile'
import { FLOTET_V1 } from '../pin-design/defaults'
import OwnDesignProvider from '../pin-creator/OwnDesignProvider'
import PinCreator from '../pin-creator/PinCreator'
import type { AuthBackend, AuthUser, PinDesignBackend } from '../supabase/backend'
import { resetFakeWebGL } from '../test/fakeWebGL'
import { FullscreenButton, FullscreenProvider } from './index'

vi.mock('three', async (importOriginal) =>
  (await import('../test/fakeWebGL')).withFakeWebGL(await importOriginal<object>()),
)

let current: Element | null
let request: ReturnType<typeof vi.fn>
let exit: ReturnType<typeof vi.fn>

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
const enterButton = () => screen.getByRole('button', { name: 'Enter fullscreen' })
const exitButton = () => screen.getByRole('button', { name: 'Exit fullscreen' })

beforeEach(() => {
  current = null
  resetFakeWebGL()
})
afterEach(() => {
  for (const key of ['fullscreenEnabled', 'fullscreenElement', 'exitFullscreen']) {
    delete (document as unknown as Record<string, unknown>)[key]
  }
  delete (HTMLElement.prototype as unknown as Record<string, unknown>).requestFullscreen
  resetFakeWebGL()
})

describe('FullscreenProvider and button', () => {
  function renderButton() {
    const user = userEvent.setup()
    render(
      <FullscreenProvider>
        <FullscreenButton />
      </FullscreenProvider>,
    )
    return user
  }

  it('renders no button when fullscreen is unsupported', () => {
    renderButton()
    expect(screen.queryByRole('button', { name: /fullscreen/i })).toBeNull()
  })

  it('requests fullscreen on the root element and switches the label only after fullscreenchange', async () => {
    installFullscreenApi()
    const user = renderButton()
    expect(enterButton().getAttribute('aria-pressed')).toBe('false')
    await user.click(enterButton())
    expect(request).toHaveBeenCalledTimes(1)
    expect(request.mock.contexts[0]).toBe(document.documentElement)
    expect(enterButton()).toBeTruthy()
    setFullscreen(document.documentElement)
    expect(exitButton().getAttribute('aria-pressed')).toBe('true')
  })

  it('calls exitFullscreen from the Exit button', async () => {
    installFullscreenApi()
    const user = renderButton()
    setFullscreen(document.documentElement)
    await user.click(exitButton())
    expect(exit).toHaveBeenCalledTimes(1)
  })

  it('follows an exit made by the browser or system gesture', () => {
    installFullscreenApi()
    renderButton()
    setFullscreen(document.documentElement)
    setFullscreen(null)
    expect(enterButton()).toBeTruthy()
  })

  it('stays "Enter fullscreen" and shows a polite status when the request is rejected', async () => {
    installFullscreenApi()
    request.mockImplementation(() => Promise.reject(new Error('denied')))
    const user = renderButton()
    await user.click(enterButton())
    const status = await screen.findByText('Fullscreen is not available.')
    expect(status.getAttribute('aria-live')).toBe('polite')
    expect(enterButton()).toBeTruthy()
  })
})

const ANN: AuthUser = { id: 'ann', email: 'ann@example.test' }
const authBackend = (): AuthBackend => ({
  getSession: vi.fn(async () => ANN),
  onAuthStateChange: vi.fn(() => () => {}),
  signUp: vi.fn(async () => ({ error: null, signedIn: false })),
  signIn: vi.fn(async () => ({ error: null })),
  signOut: vi.fn(async () => ({ error: null })),
  loadOwnUsername: vi.fn(async () => 'Ann_Angler'),
})
const designBackend = (): PinDesignBackend => ({
  getOwnDesign: vi.fn(async () => ({ design: FLOTET_V1 as unknown, error: null })),
  saveOwnDesign: vi.fn(async () => ({ error: null })),
})

function SignedIn({ children }: { children: ReactNode }) {
  return useAuth().status === 'signed-in' ? <>{children}</> : null
}

/** Stand-in for the app shell: view switches, the Pin Creator and the AuthPanel, with the one global button last. */
function Shell() {
  const [creator, setCreator] = useState(false)
  const [auth, setAuth] = useState(false)
  const [mapView, setMapView] = useState(false)
  return (
    <FullscreenProvider>
      <AuthProvider backend={authBackend()}>
        <OwnDesignProvider backend={designBackend()}>
          <MapContext.Provider value={{ map: null, mapView }}>
            <button type="button" onClick={() => setCreator(true)}>Open creator</button>
            <button type="button" onClick={() => setAuth((a) => !a)}>Toggle auth</button>
            <button type="button" onClick={() => setMapView((v) => !v)}>Toggle view</button>
            <MobileMenu mapView={mapView} />
            {auth && <AuthPanel onClose={() => setAuth(false)} />}
            <SignedIn>{creator && <PinCreator onClose={() => setCreator(false)} />}</SignedIn>
          </MapContext.Provider>
          <FullscreenButton />
        </OwnDesignProvider>
      </AuthProvider>
    </FullscreenProvider>
  )
}

async function setupShell() {
  const user = userEvent.setup()
  render(<Shell />)
  await screen.findByRole('button', { name: 'Open creator' })
  return user
}
async function openCreator(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Open creator' }))
  await screen.findByRole('button', { name: 'Add layer' })
}
const fullscreenButtons = () => screen.queryAllByRole('button', { name: /fullscreen/i })

describe('global fullscreen with the Pin Creator', () => {
  const original = window.matchMedia
  afterEach(() => {
    window.matchMedia = original
  })

  it('has exactly one fullscreen button, also while the Pin Creator is open on a phone', async () => {
    window.matchMedia = ((query: string) => ({
      matches: query === MOBILE_QUERY,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia
    installFullscreenApi()
    const user = await setupShell()
    expect(fullscreenButtons()).toHaveLength(1)
    await openCreator(user)
    expect(fullscreenButtons()).toHaveLength(1)
    expect((enterButton() as HTMLButtonElement).disabled).toBe(false)
  })

  it('opening and closing the Pin Creator never exits fullscreen', async () => {
    installFullscreenApi()
    const user = await setupShell()
    setFullscreen(document.documentElement)
    await openCreator(user)
    expect(exitButton()).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog', { name: 'Pin Creator' })).toBeNull()
    expect(exit).not.toHaveBeenCalled()
    expect(exitButton()).toBeTruthy()
  })

  it('switching views, opening the AuthPanel and the menu never exits fullscreen', async () => {
    window.matchMedia = ((query: string) => ({
      matches: query === MOBILE_QUERY,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia
    installFullscreenApi()
    const user = await setupShell()
    setFullscreen(document.documentElement)
    await user.click(screen.getByRole('button', { name: 'Toggle view' }))
    await user.click(screen.getByRole('button', { name: 'Open navigation menu' }))
    await user.click(screen.getByRole('button', { name: 'Toggle auth' }))
    expect(await screen.findByRole('dialog')).toBeTruthy()
    expect(exit).not.toHaveBeenCalled()
    expect(exitButton()).toBeTruthy()
  })

  it('Escape while fullscreen does not open the discard dialog; without fullscreen it does', async () => {
    installFullscreenApi()
    const user = await setupShell()
    await openCreator(user)
    await user.click(screen.getByRole('button', { name: 'Cube' }))
    setFullscreen(document.documentElement)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('alertdialog')).toBeNull()
    setFullscreen(null)
    await user.keyboard('{Escape}')
    expect(screen.getByRole('alertdialog')).toBeTruthy()
  })

  it('toggling fullscreen keeps the draft and the dirty state', async () => {
    installFullscreenApi()
    const user = await setupShell()
    await openCreator(user)
    await user.click(screen.getByRole('button', { name: 'Cube' }))
    expect(screen.getByText('Unsaved changes')).toBeTruthy()
    await user.click(enterButton())
    setFullscreen(document.documentElement)
    expect(screen.getByText('Unsaved changes')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Cube' }).getAttribute('aria-pressed')).toBe('true')
    setFullscreen(null)
    expect(screen.getByText('Unsaved changes')).toBeTruthy()
  })

  it('keeps the global button in the dialog Tab cycle', async () => {
    // jsdom has no layout, so every element would count as hidden to the trap.
    Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
      get(this: HTMLElement) {
        return this.closest('[hidden]') ? null : document.body
      },
      configurable: true,
    })
    try {
      installFullscreenApi()
      const user = await setupShell()
      await openCreator(user)
      const dialog = screen.getByRole('dialog', { name: 'Pin Creator' })
      const tabbables = Array.from(dialog.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled])')).filter(
        (el) => !el.closest('[hidden]'),
      )
      const global = enterButton()
      tabbables[tabbables.length - 1].focus()
      await user.tab()
      expect(document.activeElement).toBe(global)
      await user.tab()
      expect(document.activeElement).toBe(tabbables[0])
      await user.tab({ shift: true })
      expect(document.activeElement).toBe(global)
      await user.tab({ shift: true })
      expect(document.activeElement).toBe(tabbables[tabbables.length - 1])
      expect(within(dialog).queryByRole('button', { name: /fullscreen/i })).toBeNull()
    } finally {
      delete (HTMLElement.prototype as unknown as Record<string, unknown>).offsetParent
    }
  })
})

describe('fullscreen status message', () => {
  it('status clears itself', async () => {
    installFullscreenApi()
    request.mockImplementation(() => Promise.reject(new Error('denied')))
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      render(
        <FullscreenProvider>
          <FullscreenButton />
        </FullscreenProvider>,
      )
      await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(enterButton())
      expect(await screen.findByText('Fullscreen is not available.')).toBeTruthy()
      act(() => {
        vi.advanceTimersByTime(5000)
      })
      await waitFor(() => expect(screen.queryByText('Fullscreen is not available.')).toBeNull())
    } finally {
      vi.useRealTimers()
    }
  })
})
