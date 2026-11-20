import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import AuthProvider from '../auth/AuthProvider'
import { useAuth } from '../auth/AuthContext'
import { FLOTET_V1 } from '../pin-design/defaults'
import type { AuthBackend, AuthUser, PinDesignBackend } from '../supabase/backend'
import OwnDesignProvider from './OwnDesignProvider'
import PinCreator from './PinCreator'

// The real preview needs WebGL. This stub only offers a button that does what a tap on layer 3 does.
vi.mock('./PinPreviewCanvas', () => ({
  default: ({ onSelectLayer }: { onSelectLayer?: (index: number) => void }) => (
    <button type="button" onClick={() => onSelectLayer?.(2)}>
      stub tap on top layer
    </button>
  ),
}))

const ANN: AuthUser = { id: 'ann', email: 'ann@example.test' }
const auth: AuthBackend = {
  getSession: vi.fn(async () => ANN),
  onAuthStateChange: vi.fn(() => () => {}),
  signUp: vi.fn(async () => ({ error: null, signedIn: false })),
  signIn: vi.fn(async () => ({ error: null })),
  signOut: vi.fn(async () => ({ error: null })),
  loadOwnUsername: vi.fn(async () => 'Ann_Angler'),
}
const designs: PinDesignBackend = {
  getOwnDesign: vi.fn(async () => ({ design: FLOTET_V1 as unknown, error: null })),
  saveOwnDesign: vi.fn(async () => ({ error: null })),
}
function SignedIn({ children }: { children: ReactNode }) {
  return useAuth().status === 'signed-in' ? <>{children}</> : null
}

describe('PinCreator selecting a layer from the 3D preview', () => {
  it('selects the layer in the list and settings without marking the design dirty', async () => {
    const user = userEvent.setup()
    render(
      <AuthProvider backend={auth}>
        <OwnDesignProvider backend={designs}>
          <SignedIn>
            <PinCreator onClose={() => {}} />
          </SignedIn>
        </OwnDesignProvider>
      </AuthProvider>,
    )
    await screen.findByRole('button', { name: 'Add layer' })
    expect(screen.getByRole('button', { name: /Layer 1/ }).getAttribute('aria-pressed')).toBe('true')
    await user.click(screen.getByRole('button', { name: /^Size /, expanded: false }))
    await user.click(screen.getByRole('button', { name: 'stub tap on top layer' }))
    expect(screen.getByRole('button', { name: /Layer 3/ }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: /Layer 1/ }).getAttribute('aria-pressed')).toBe('false')
    expect(screen.getByRole('heading', { name: 'Layer 3 settings' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Size Small' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.queryByText('Unsaved changes')).toBeNull()
    expect((screen.getByRole('button', { name: 'Save pin design' }) as HTMLButtonElement).disabled).toBe(true)
  })
})
