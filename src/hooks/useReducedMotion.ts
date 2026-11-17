import { useSyncExternalStore } from 'react'

export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'

function hasMatchMedia(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
}

function subscribe(onChange: () => void): () => void {
  if (!hasMatchMedia()) return () => {}
  const mql = window.matchMedia(REDUCED_MOTION_QUERY)
  mql.addEventListener('change', onChange)
  return () => mql.removeEventListener('change', onChange)
}

function getSnapshot(): boolean {
  return hasMatchMedia() ? window.matchMedia(REDUCED_MOTION_QUERY).matches : false
}

function getServerSnapshot(): boolean {
  return false
}

/**
 * Returns true when animations should be reduced.
 * An explicit in-app override (boolean) takes precedence over the OS preference.
 */
export function useReducedMotion(inAppOverride?: boolean): boolean {
  const osPreference = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
  return typeof inAppOverride === 'boolean' ? inAppOverride : osPreference
}
