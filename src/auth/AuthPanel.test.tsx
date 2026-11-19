import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import MainMenuOverlay from '../components/MainMenuOverlay'
import { MapContext } from '../components/MapContext'
import type { AuthBackend, AuthUser } from '../supabase/backend'
import { createBackendFromEnv } from '../supabase/client'
import AuthProvider from './AuthProvider'

const USER: AuthUser = { id: 'u1', email: 'ann@example.test' }

function fakeBackend(overrides: Partial<AuthBackend> = {}, initial: AuthUser | null = null) {
  let listener: ((u: AuthUser | null) => void) | null = null
  const backend: AuthBackend = {
    getSession: vi.fn(async () => initial),
    onAuthStateChange: vi.fn((cb) => {
      listener = cb
      return () => {
        listener = null
      }
    }),
    signUp: vi.fn(async () => ({ error: null, signedIn: false })),
    signIn: vi.fn(async () => {
      listener?.(USER)
      return { error: null }
    }),
    signOut: vi.fn(async () => {
      listener?.(null)
      return { error: null }
    }),
    loadOwnUsername: vi.fn(async () => 'Ann_Angler'),
    ...overrides,
  }
  return backend
}

function renderApp(backend: AuthBackend | null) {
  return render(
    <AuthProvider backend={backend}>
      <MapContext.Provider value={{ map: null, mapView: false }}>
        <MainMenuOverlay />
      </MapContext.Provider>
    </AuthProvider>,
  )
}

async function openProfile() {
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'My Profile' }))
  return user
}

async function fillSignIn(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('Email'), 'ann@example.test')
  await user.type(screen.getByLabelText('Password'), 'secret1{Enter}')
}

describe('auth panel', () => {
  it('sign-up sends options.data.username and shows the verification notice', async () => {
    const backend = fakeBackend()
    renderApp(backend)
    const user = await openProfile()
    await user.click(screen.getByRole('button', { name: 'Sign up' }))
    await user.type(screen.getByLabelText(/Username/), 'Ann_Angler')
    await user.type(screen.getByLabelText('Email'), 'ann@example.test')
    await user.type(screen.getByLabelText('Password'), 'secret1')
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByText('Check your email to confirm your account.')).toBeTruthy()
    expect(backend.signUp).toHaveBeenCalledWith({
      email: 'ann@example.test',
      password: 'secret1',
      username: 'Ann_Angler',
      emailRedirectTo: window.location.origin + import.meta.env.BASE_URL,
    })
  })

  it('blocks an invalid username and a short password before calling the server', async () => {
    const backend = fakeBackend()
    renderApp(backend)
    const user = await openProfile()
    await user.click(screen.getByRole('button', { name: 'Sign up' }))
    await user.type(screen.getByLabelText(/Username/), 'a b')
    await user.type(screen.getByLabelText('Email'), 'ann@example.test')
    await user.type(screen.getByLabelText('Password'), 'secret1')
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/Username must be 3 to 20/)

    await user.clear(screen.getByLabelText(/Username/))
    await user.type(screen.getByLabelText(/Username/), 'Ann_Angler')
    await user.clear(screen.getByLabelText('Password'))
    await user.type(screen.getByLabelText('Password'), '12345')
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/at least 6/)
    expect(backend.signUp).not.toHaveBeenCalled()
  })

  it('shows a taken-username message from the server', async () => {
    const backend = fakeBackend({
      signUp: vi.fn(async () => ({ error: { message: 'Database error saving new user' }, signedIn: false })),
    })
    renderApp(backend)
    const user = await openProfile()
    await user.click(screen.getByRole('button', { name: 'Sign up' }))
    await user.type(screen.getByLabelText(/Username/), 'Ann_Angler')
    await user.type(screen.getByLabelText('Email'), 'ann@example.test')
    await user.type(screen.getByLabelText('Password'), 'secret1')
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/already taken/)
  })

  it('sign-in success shows the username, and sign-out returns to the forms', async () => {
    const backend = fakeBackend()
    renderApp(backend)
    const user = await openProfile()
    await fillSignIn(user)
    expect(await screen.findByText('Signed in as Ann_Angler')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(await screen.findByLabelText('Email')).toBeTruthy()
    expect(screen.queryByText(/Signed in as/)).toBeNull()
  })

  it('shows clear errors for invalid credentials and unconfirmed email', async () => {
    const signIn = vi
      .fn()
      .mockResolvedValueOnce({ error: { code: 'invalid_credentials' } })
      .mockResolvedValueOnce({ error: { code: 'email_not_confirmed' } })
    renderApp(fakeBackend({ signIn }))
    const user = await openProfile()
    await fillSignIn(user)
    expect((await screen.findByRole('alert')).textContent).toBe('Incorrect email or password.')
    await user.type(screen.getByLabelText('Password'), '{Enter}')
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toMatch(/email address is not confirmed/),
    )
  })

  it('restores a session on mount and shows the username', async () => {
    renderApp(fakeBackend({}, USER))
    await openProfile()
    expect(await screen.findByText('Signed in as Ann_Angler')).toBeTruthy()
  })

  it('shows "Sign-in is not configured." and still renders the menu without a backend', async () => {
    renderApp(null)
    expect(screen.getByRole('button', { name: 'World Map' })).toBeTruthy()
    await openProfile()
    expect(screen.getByText('Sign-in is not configured.')).toBeTruthy()
    expect(screen.queryByLabelText('Email')).toBeNull()
  })

  it('closes on Escape and unsubscribes on unmount', async () => {
    const backend = fakeBackend()
    const { unmount } = renderApp(backend)
    const user = await openProfile()
    expect(screen.getByRole('dialog', { name: 'My Profile' })).toBeTruthy()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'My Profile' }))
    unmount()
    expect(backend.onAuthStateChange).toHaveBeenCalledTimes(1)
  })

  it('createBackendFromEnv returns null when variables are missing', () => {
    expect(createBackendFromEnv(undefined, 'key')).toBeNull()
    expect(createBackendFromEnv('http://127.0.0.1:54321', '')).toBeNull()
  })
})


