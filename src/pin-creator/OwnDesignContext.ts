import { createContext, useContext } from 'react'
import { FLOTET_V1 } from '../pin-design/defaults'
import type { PinDesign } from '../pin-design/types'
import type { PinDesignBackend } from '../supabase/backend'

export interface OwnDesignState {
  /** Null when Supabase is not configured. */
  backend: PinDesignBackend | null
  /** The user's saved design. Flötet while loading, when signed out, or when nothing valid is stored. */
  design: PinDesign
  /** `error`: the stored design could not be read (design is Flötet then). */
  status: 'idle' | 'loading' | 'ready' | 'error'
  /** Validates, stores and, on success, shows the design at once. Resolves to an error message or null. */
  save(design: PinDesign): Promise<string | null>
}

export const OwnDesignContext = createContext<OwnDesignState>({
  backend: null,
  design: FLOTET_V1,
  status: 'idle',
  save: async () => 'Saving is not available.',
})

export function useOwnDesign(): OwnDesignState {
  return useContext(OwnDesignContext)
}
