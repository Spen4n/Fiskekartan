import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AuthProvider from '../auth/AuthProvider'
import { MOBILE_QUERY } from '../hooks/useIsMobile'
import type { AuthBackend } from '../supabase/backend'
import MainMenuOverlay from './MainMenuOverlay'
import { MapContext } from './MapContext'
import MobileMenu from './MobileMenu'

function installMatchMedia(mobile: boolean) {
  window.matchMedia = vi.fn((query: string) => ({
    matches: query === MOBILE_QUERY && mobile,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia
}

function renderMenu(mapView = false, onSelect?: () => void) {
  return render(
    <MapContext.Provider value={{ map: null, mapView }}>
      <MobileMenu mapView={mapView} onSelect={onSelect} />
    </MapContext.Provider>,
  )
}

const button = () => screen.getByRole('button', { name: 'Open navigation menu' })

describe('MobileMenu', () => {
  let original: typeof window.matchMedia

  beforeEach(() => {
    original = window.matchMedia
    installMatchMedia(true)
  })
  afterEach(() => {
    window.matchMedia = original
  })

  it('renders nothing on viewports of 768 px or wider', () => {
    installMatchMedia(false)
    renderMenu()
    expect(screen.queryByRole('button', { name: 'Open navigation menu' })).toBeNull()
  })

  it('is collapsed on first render', () => {
    renderMenu()
    expect(button().getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('button', { name: 'World Map' })).toBeNull()
    const panelId = button().getAttribute('aria-controls')!
    expect(document.getElementById(panelId)!.hidden).toBe(true)
  })

  it('toggles aria-expanded and shows the Main_Menu content in order', async () => {
    const user = userEvent.setup()
    renderMenu()
    await user.click(button())
    expect(button().getAttribute('aria-expanded')).toBe('true')
    const panel = document.getElementById(button().getAttribute('aria-controls')!)!
    expect(panel.hidden).toBe(false)
    const labels = Array.from(panel.querySelectorAll('button')).map((b) => b.textContent)
    expect(labels).toEqual(['World Map', 'Fish Compendium', 'My Profile', 'Options'])
    expect(screen.getByLabelText('Go to continent')).toBeTruthy()
    await user.click(button())
    expect(button().getAttribute('aria-expanded')).toBe('false')
  })

  it('closes on Escape and returns focus to the button', async () => {
    const user = userEvent.setup()
    renderMenu()
    await user.click(button())
    await user.click(screen.getByLabelText('Go to continent'))
    await user.keyboard('{Escape}')
    expect(button().getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(button())
  })

  it('keeps Trophies and News non-interactive and visually disabled', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    renderMenu(false, onSelect)
    await user.click(button())
    const placeholders = Array.from(document.querySelectorAll('.menu-placeholder'))
    expect(placeholders.map((p) => p.textContent)).toEqual(['Trophies', 'News'])
    for (const placeholder of placeholders) {
      expect(placeholder.getAttribute('aria-disabled')).toBe('true')
      expect(placeholder.querySelector('button, a, input, select, [tabindex]')).toBeNull()
      await user.click(placeholder)
    }
    expect(onSelect).not.toHaveBeenCalled()
    expect(button().getAttribute('aria-expanded')).toBe('true')
  })

  it('shows the map menu items in Map_View', async () => {
    const user = userEvent.setup()
    renderMenu(true)
    await user.click(button())
    const panel = document.getElementById(button().getAttribute('aria-controls')!)!
    const labels = Array.from(panel.querySelectorAll('button')).map((b) => b.textContent)
    expect(labels).toEqual(['Fish Compendium', 'My Profile', 'Options'])
    expect(document.querySelector('.menu-placeholder')).toBeNull()
  })
})

describe('MobileMenu in MainMenuOverlay', () => {
  let original: typeof window.matchMedia

  beforeEach(() => {
    original = window.matchMedia
    installMatchMedia(true)
  })
  afterEach(() => {
    window.matchMedia = original
  })

  const backend: AuthBackend = {
    getSession: vi.fn(async () => null),
    onAuthStateChange: vi.fn(() => () => {}),
    signUp: vi.fn(async () => ({ error: null, signedIn: false })),
    signIn: vi.fn(async () => ({ error: null })),
    signOut: vi.fn(async () => ({ error: null })),
    loadOwnUsername: vi.fn(async () => null),
  }

  for (const mapView of [false, true]) {
    it(`selecting My Profile opens the auth panel (mapView=${mapView})`, async () => {
      const user = userEvent.setup()
      render(
        <AuthProvider backend={backend}>
          <MapContext.Provider value={{ map: null, mapView }}>
            <MainMenuOverlay />
          </MapContext.Provider>
        </AuthProvider>,
      )
      await user.click(button())
      const panel = document.getElementById(button().getAttribute('aria-controls')!)!
      await user.click(within(panel).getByRole('button', { name: 'My Profile' }))
      expect(await screen.findByLabelText('Email')).toBeTruthy()
      expect(button().getAttribute('aria-expanded')).toBe('false')
    })
  }
})
