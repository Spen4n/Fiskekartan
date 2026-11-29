import { createContext, useContext, useEffect } from 'react'
import type { OwnPin, PinsBackend } from './api'

export interface OwnPinsState {
  /** Null when Supabase is not configured. */
  backend: PinsBackend | null
  pins: OwnPin[]
  status: 'idle' | 'loading' | 'ready' | 'error'
  ensureList(): void
  revision: number
  reload(): void
}

export const OwnPinsContext = createContext<OwnPinsState>({
  backend: null,
  pins: [],
  status: 'idle',
  ensureList: () => {},
  revision: 0,
  reload: () => {},
})

/** Only list consumers request the personal collection. Map reads and actions
 * can use the same authenticated backend and invalidation without that download. */
export function useOwnPins(needsList = true): OwnPinsState {
  const state = useContext(OwnPinsContext)
  const { ensureList } = state
  useEffect(() => {
    if (needsList) ensureList()
  }, [needsList, ensureList])
  return state
}
