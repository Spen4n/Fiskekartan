import { useState, type ReactNode } from 'react'
import type { PinImagesBackend } from '../../supabase/backend'
import { createDefaultPinImagesBackend } from '../../supabase/client'
import { PinImagesContext } from './PinImagesContext'

export interface PinImagesProviderProps {
  /** Inject a fake in tests. `null` means "not configured". Defaults to the env-based client. */
  backend?: PinImagesBackend | null
  children: ReactNode
}

export default function PinImagesProvider({ backend: backendProp, children }: PinImagesProviderProps) {
  const [defaultBackend] = useState(() => (backendProp === undefined ? createDefaultPinImagesBackend() : null))
  const backend = backendProp === undefined ? defaultBackend : backendProp
  return <PinImagesContext.Provider value={backend}>{children}</PinImagesContext.Provider>
}
