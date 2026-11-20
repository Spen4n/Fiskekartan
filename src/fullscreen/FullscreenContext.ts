import { createContext, useContext } from 'react'

export interface FullscreenValue {
  /** The browser allows fullscreen for the whole app. */
  supported: boolean
  /** True while any element is fullscreen. Follows fullscreenchange only. */
  active: boolean
  /** Short status text after a refused request, or null. */
  message: string | null
  enter: () => void
  exit: () => void
  toggle: () => void
}

export const FullscreenContext = createContext<FullscreenValue | null>(null)

export function useFullscreen(): FullscreenValue {
  const value = useContext(FullscreenContext)
  if (!value) throw new Error('useFullscreen must be used inside FullscreenProvider')
  return value
}
