import { useSyncExternalStore } from 'react'

/** Viewports narrower than 768 px use the Mobile_Menu instead of the Sidebar. */
export const MOBILE_QUERY = '(max-width: 767px)'

function hasMatchMedia(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
}

function subscribe(onChange: () => void): () => void {
  if (!hasMatchMedia()) return () => {}
  const mql = window.matchMedia(MOBILE_QUERY)
  mql.addEventListener('change', onChange)
  return () => mql.removeEventListener('change', onChange)
}

function getSnapshot(): boolean {
  return hasMatchMedia() ? window.matchMedia(MOBILE_QUERY).matches : false
}

/** True while the viewport is narrower than 768 px. */
export function useIsMobile(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, () => false)
}
