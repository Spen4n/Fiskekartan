import { createContext, useContext } from 'react'
import type { OwnPin, PinsBackend } from './api'

export interface OwnPinsState {
  /** Null when Supabase is not configured. */
  backend: PinsBackend | null
  pins: OwnPin[]
  status: 'idle' | 'loading' | 'ready' | 'error'
  reload(): void
}

export const OwnPinsContext = createContext<OwnPinsState>({
  backend: null,
  pins: [],
  status: 'idle',
  reload: () => {},
})

export function useOwnPins(): OwnPinsState {
  return useContext(OwnPinsContext)
}
