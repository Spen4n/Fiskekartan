import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { REDUCED_MOTION_QUERY, useReducedMotion } from './useReducedMotion'

type Listener = () => void

function installFakeMatchMedia(initial: boolean) {
  const listeners = new Set<Listener>()
  const state = { matches: initial }
  const addEventListener = vi.fn((type: string, cb: Listener) => {
    if (type === 'change') listeners.add(cb)
  })
  const removeEventListener = vi.fn((type: string, cb: Listener) => {
    if (type === 'change') listeners.delete(cb)
  })
  const matchMedia = vi.fn((query: string) => ({
    get matches() {
      return query === REDUCED_MOTION_QUERY && state.matches
    },
    media: query,
    addEventListener,
    removeEventListener,
  }))
  window.matchMedia = matchMedia as unknown as typeof window.matchMedia
  return {
    listeners,
    addEventListener,
    removeEventListener,
    set(value: boolean) {
      state.matches = value
      for (const cb of [...listeners]) cb()
    },
  }
}

describe('useReducedMotion', () => {
  let original: typeof window.matchMedia

  beforeEach(() => {
    original = window.matchMedia
  })

  afterEach(() => {
    window.matchMedia = original
  })

  it('returns false when the OS preference does not match', () => {
    installFakeMatchMedia(false)
    const { result } = renderHook(() => useReducedMotion())
    expect(result.current).toBe(false)
  })

  it('returns true when the OS preference matches', () => {
    installFakeMatchMedia(true)
    const { result } = renderHook(() => useReducedMotion())
    expect(result.current).toBe(true)
  })

  it('updates when a change event fires', () => {
    const fake = installFakeMatchMedia(false)
    const { result } = renderHook(() => useReducedMotion())
    expect(result.current).toBe(false)
    act(() => fake.set(true))
    expect(result.current).toBe(true)
    act(() => fake.set(false))
    expect(result.current).toBe(false)
  })

  it('lets inAppOverride=true win over an OS value of false', () => {
    installFakeMatchMedia(false)
    const { result } = renderHook(() => useReducedMotion(true))
    expect(result.current).toBe(true)
  })

  it('lets inAppOverride=false win over an OS value of true', () => {
    const fake = installFakeMatchMedia(true)
    const { result } = renderHook(() => useReducedMotion(false))
    expect(result.current).toBe(false)
    act(() => fake.set(true))
    expect(result.current).toBe(false)
  })

  it('removes its change listener on unmount', () => {
    const fake = installFakeMatchMedia(false)
    const { unmount } = renderHook(() => useReducedMotion())
    expect(fake.listeners.size).toBe(1)
    unmount()
    expect(fake.removeEventListener).toHaveBeenCalledWith('change', expect.any(Function))
    expect(fake.listeners.size).toBe(0)
  })

  it('returns false when window.matchMedia is undefined', () => {
    // @ts-expect-error simulate an environment without matchMedia
    window.matchMedia = undefined
    const { result } = renderHook(() => useReducedMotion())
    expect(result.current).toBe(false)
  })
})
