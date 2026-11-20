import { act, render, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import AuthProvider from '../auth/AuthProvider'
import { FLOTET_V1 } from '../pin-design/defaults'
import type { PinDesign } from '../pin-design/types'
import type { AuthBackend, AuthUser, PinDesignBackend } from '../supabase/backend'
import { useOwnDesign, type OwnDesignState } from './OwnDesignContext'
import OwnDesignProvider from './OwnDesignProvider'

const ANN: AuthUser = { id: 'ann', email: 'ann@example.test' }
const BOB: AuthUser = { id: 'bob', email: 'bob@example.test' }

const annDesign: PinDesign = {
  schemaVersion: 1,
  paletteVersion: 1,
  shapes: [{ shape: 'heart', color: 12, size: 'L', rotX: 15, rotY: 30, gapAbove: 1 }],
}
const bobDesign: PinDesign = {
  schemaVersion: 1,
  paletteVersion: 1,
  shapes: [{ shape: 'torus', color: 40, size: 'S', rotX: 0, rotY: 90, gapAbove: 0 }],
}

function fakeAuth(initial: AuthUser | null) {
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
    signIn: vi.fn(async () => ({ error: null })),
    signOut: vi.fn(async () => ({ error: null })),
    loadOwnUsername: vi.fn(async () => 'Ann_Angler'),
  }
  return { backend, emit: (u: AuthUser | null) => act(() => listener?.(u)) }
}

function fakeDesignBackend(overrides: Partial<PinDesignBackend> = {}): PinDesignBackend {
  return {
    getOwnDesign: vi.fn(async () => ({ design: annDesign as unknown, error: null })),
    saveOwnDesign: vi.fn(async () => ({ error: null })),
    ...overrides,
  }
}

function setup(backend: PinDesignBackend, user: AuthUser | null = ANN) {
  const auth = fakeAuth(user)
  const seen: { current: OwnDesignState | null } = { current: null }
  function Probe() {
    seen.current = useOwnDesign()
    return null
  }
  render(
    <AuthProvider backend={auth.backend}>
      <OwnDesignProvider backend={backend}>
        <Probe />
      </OwnDesignProvider>
    </AuthProvider>,
  )
  return { auth, seen }
}

describe('OwnDesignProvider', () => {
  it('loads the own design on sign-in and validates it', async () => {
    const { seen } = setup(fakeDesignBackend())
    await waitFor(() => expect(seen.current?.status).toBe('ready'))
    expect(seen.current?.design).toEqual(annDesign)
  })

  it.each([
    ['missing', null],
    ['invalid', { schemaVersion: 1, paletteVersion: 1, shapes: [] }],
  ])('falls back to Flötet when the stored design is %s', async (_name, stored) => {
    const { seen } = setup(fakeDesignBackend({ getOwnDesign: vi.fn(async () => ({ design: stored, error: null })) }))
    await waitFor(() => expect(seen.current?.status).toBe('ready'))
    expect(seen.current?.design).toEqual(FLOTET_V1)
  })

  it('reports an error and uses Flötet when the read fails', async () => {
    const { seen } = setup(
      fakeDesignBackend({ getOwnDesign: vi.fn(async () => ({ design: null, error: { code: 'x' } })) }),
    )
    await waitFor(() => expect(seen.current?.status).toBe('error'))
    expect(seen.current?.design).toEqual(FLOTET_V1)
  })

  it('clears on sign-out and loads the next user, ignoring a late response of the previous user', async () => {
    let resolveAnn: (v: { design: unknown; error: null }) => void = () => {}
    const getOwnDesign = vi
      .fn()
      .mockImplementationOnce(() => new Promise((r) => (resolveAnn = r)))
      .mockResolvedValue({ design: bobDesign, error: null })
    const { auth, seen } = setup(fakeDesignBackend({ getOwnDesign }))
    await waitFor(() => expect(getOwnDesign).toHaveBeenCalledTimes(1))
    await auth.emit(BOB)
    await waitFor(() => expect(seen.current?.design).toEqual(bobDesign))
    await act(async () => resolveAnn({ design: annDesign, error: null }))
    expect(seen.current?.design).toEqual(bobDesign)
    await auth.emit(null)
    expect(seen.current?.design).toEqual(FLOTET_V1)
    expect(seen.current?.status).toBe('idle')
  })

  it('save validates, stores and shows the new design at once', async () => {
    const backend = fakeDesignBackend()
    const { seen } = setup(backend)
    await waitFor(() => expect(seen.current?.status).toBe('ready'))
    let result: string | null = 'unset'
    await act(async () => {
      result = await seen.current!.save(bobDesign)
    })
    expect(result).toBeNull()
    expect(backend.saveOwnDesign).toHaveBeenCalledWith(bobDesign)
    expect(seen.current?.design).toEqual(bobDesign)
  })

  it('save rejects an invalid design without calling the backend', async () => {
    const backend = fakeDesignBackend()
    const { seen } = setup(backend)
    await waitFor(() => expect(seen.current?.status).toBe('ready'))
    const invalid = { ...annDesign, shapes: [{ ...annDesign.shapes[0], rotX: 10 }] } as PinDesign
    let result: string | null = null
    await act(async () => {
      result = await seen.current!.save(invalid)
    })
    expect(result).toMatch(/not valid/)
    expect(backend.saveOwnDesign).not.toHaveBeenCalled()
    expect(seen.current?.design).toEqual(annDesign)
  })

  it.each([
    ['23514', /database rejected/],
    ['not_found', /could not be found/],
    ['other', /Could not save/],
  ])('maps the backend error %s to a clear message and keeps the saved design', async (code, pattern) => {
    const backend = fakeDesignBackend({ saveOwnDesign: vi.fn(async () => ({ error: { code } })) })
    const { seen } = setup(backend)
    await waitFor(() => expect(seen.current?.status).toBe('ready'))
    let result: string | null = null
    await act(async () => {
      result = await seen.current!.save(bobDesign)
    })
    expect(result).toMatch(pattern)
    expect(seen.current?.design).toEqual(annDesign)
  })
})
