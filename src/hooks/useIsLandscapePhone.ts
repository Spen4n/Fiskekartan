import { useSyncExternalStore } from 'react'

/** Phones held sideways: wide but short. Keep in sync with the landscape block in PinCreator.css. */
export const LANDSCAPE_PHONE_QUERY = '(orientation: landscape) and (max-height: 500px)'

function hasMatchMedia(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
}

function subscribe(onChange: () => void): () => void {
  if (!hasMatchMedia()) return () => {}
  const mql = window.matchMedia(LANDSCAPE_PHONE_QUERY)
  mql.addEventListener('change', onChange)
  return () => mql.removeEventListener('change', onChange)
}

function getSnapshot(): boolean {
  return hasMatchMedia() ? window.matchMedia(LANDSCAPE_PHONE_QUERY).matches : false
}

/** True while the viewport is landscape and at most 500 px tall. Updates on rotation. */
export function useIsLandscapePhone(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, () => false)
}
