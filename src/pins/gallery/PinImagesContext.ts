import { createContext, useContext } from 'react'
import type { PinImagesBackend } from '../../supabase/backend'

/**
 * The pin images backend, or `null` when Supabase is not configured or no provider is mounted.
 * Components then hide photo features instead of failing.
 */
export const PinImagesContext = createContext<PinImagesBackend | null>(null)

export function usePinImagesBackend(): PinImagesBackend | null {
  return useContext(PinImagesContext)
}
