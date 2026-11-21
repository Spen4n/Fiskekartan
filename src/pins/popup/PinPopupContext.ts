import { createContext, useContext } from 'react'
import type { PermitRequired, PinPopupBackend, PinVisibility } from '../../supabase/backend'

/** Basic fields the opener already knows (the map has them); shown while the full details load. */
export interface KnownPinFields {
  name: string
  permitRequired: PermitRequired
  visibility: PinVisibility
  pinType: 'normal' | 'favorite'
}

export interface PinPopupApi {
  /** The one entry point: any view (map, profiles, favourite lists) opens the same panel by pin id. */
  openPinPopup(pinId: string, known?: KnownPinFields): void
  closePinPopup(): void
  /** Id of the open pin, or null. */
  openPinId: string | null
}

export const PinPopupContext = createContext<PinPopupApi>({
  openPinPopup: () => {},
  closePinPopup: () => {},
  openPinId: null,
})

export function usePinPopup(): PinPopupApi {
  return useContext(PinPopupContext)
}

/** The popup backend, or null when Supabase is not configured. */
export const PinPopupBackendContext = createContext<PinPopupBackend | null>(null)

export function usePinPopupBackend(): PinPopupBackend | null {
  return useContext(PinPopupBackendContext)
}
