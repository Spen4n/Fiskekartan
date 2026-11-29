import { createContext, useContext } from 'react'
import type { PinImagesBackend } from '../../supabase/backend'

/** Refresh signed image URLs before their 600-second lifetime ends. */
export const IMAGE_REFRESH_MS = 9 * 60 * 1000

/**
 * The pin images backend, or `null` when Supabase is not configured or no provider is mounted.
 * Components then hide photo features instead of failing.
 */
export const PinImagesContext = createContext<PinImagesBackend | null>(null)

export function usePinImagesBackend(): PinImagesBackend | null {
  return useContext(PinImagesContext)
}
