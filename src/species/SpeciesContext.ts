import { createContext, useContext } from 'react'
import type { SpeciesBackend } from '../supabase/backend'

/**
 * The species backend, or `null` when Supabase is not configured or no provider is mounted.
 * Components then hide or disable species features instead of failing.
 */
export const SpeciesContext = createContext<SpeciesBackend | null>(null)

export function useSpeciesBackend(): SpeciesBackend | null {
  return useContext(SpeciesContext)
}
