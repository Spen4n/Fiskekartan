import { useState, type ReactNode } from 'react'
import type { SpeciesBackend } from '../supabase/backend'
import { createDefaultSpeciesBackend } from '../supabase/client'
import { SpeciesContext } from './SpeciesContext'

export interface SpeciesProviderProps {
  /** Inject a fake in tests. `null` means "not configured". Defaults to the env-based client. */
  backend?: SpeciesBackend | null
  children: ReactNode
}

export default function SpeciesProvider({ backend: backendProp, children }: SpeciesProviderProps) {
  const [defaultBackend] = useState(() => (backendProp === undefined ? createDefaultSpeciesBackend() : null))
  const backend = backendProp === undefined ? defaultBackend : backendProp
  return <SpeciesContext.Provider value={backend}>{children}</SpeciesContext.Provider>
}
