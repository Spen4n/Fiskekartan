import { act, render, renderHook, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import AuthProvider from '../auth/AuthProvider'
import type { AuthBackend } from '../supabase/backend'
import { useProfileNavigation } from './ProfileNavigationContext'
import ProfileNavigationProvider from './ProfileNavigationProvider'

const auth: AuthBackend = {
  getSession: vi.fn(async () => ({ id: 'ann', email: 'a@example.test' })),
  onAuthStateChange: vi.fn(() => () => {}),
  signUp: vi.fn(),
  signIn: vi.fn(),
  signOut: vi.fn(),
  loadOwnUsername: vi.fn(async () => 'Ann'),
}

function wrapperWith(withView: boolean) {
  return ({ children }: { children: ReactNode }) => (
    <AuthProvider backend={auth}>
      <ProfileNavigationProvider
        renderView={withView ? ({ target, onClose }) => <div data-testid="view" onClick={onClose}>{JSON.stringify(target)}</div> : undefined}
      >
        {children}
      </ProfileNavigationProvider>
    </AuthProvider>
  )
}

describe('ProfileNavigationProvider', () => {
  it('without a registered view nothing opens and no link is allowed', async () => {
    const { result } = renderHook(() => useProfileNavigation(), { wrapper: wrapperWith(false) })
    expect(result.current.profileViewAvailable).toBe(false)
    act(() => result.current.openProfile('bob', 'Bob'))
    expect(result.current.target).toBeNull()
  })

  it('opens by user id with a username hint, keeps the previous profile for back, and closes', async () => {
    const { result } = renderHook(() => useProfileNavigation(), { wrapper: wrapperWith(true) })
    expect(result.current.profileViewAvailable).toBe(true)
    await act(async () => {})
    act(() => result.current.openProfile('bob', 'Bob'))
    expect(result.current.target).toEqual({ userId: 'bob', username: 'Bob' })
    act(() => result.current.openProfile('cy'))
    expect(result.current.target).toEqual({ userId: 'cy', username: null })
    act(() => result.current.back())
    expect(result.current.target).toEqual({ userId: 'bob', username: 'Bob' })
    act(() => result.current.openOwnProfile())
    expect(result.current.target).toBe('self')
    act(() => result.current.closeProfile())
    expect(result.current.target).toBeNull()
  })

  it('renders the registered view for the open target', async () => {
    function Opener() {
      const { openProfile } = useProfileNavigation()
      return <button onClick={() => openProfile('bob', 'Bob')}>go</button>
    }
    const Wrapper = wrapperWith(true)
    render(
      <Wrapper>
        <Opener />
      </Wrapper>,
    )
    act(() => screen.getByText('go').click())
    expect((await screen.findByTestId('view')).textContent).toContain('"userId":"bob"')
  })
})
