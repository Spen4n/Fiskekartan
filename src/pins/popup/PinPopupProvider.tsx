import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { useAuth } from '../../auth'
import type { PinPopupBackend } from '../../supabase/backend'
import { createDefaultPinPopupBackend } from '../../supabase/client'
import PinPopup from './PinPopup'
import { PinPopupBackendContext, PinPopupContext, type KnownPinFields, type PinPopupApi } from './PinPopupContext'

export interface PinPopupProviderProps {
  /** Inject a fake in tests. `null` means "not configured". Defaults to the env-based client. */
  backend?: PinPopupBackend | null
  children: ReactNode
}

interface OpenState {
  pinId: string
  userId: string | null
  known?: KnownPinFields
}

/**
 * Owns the single pin popup. The popup belongs to the user who opened it: after sign-out or a user
 * change it reads as closed at once and its data is discarded.
 */
export default function PinPopupProvider({ backend: backendProp, children }: PinPopupProviderProps) {
  const { userId } = useAuth()
  const [defaultBackend] = useState(() => (backendProp === undefined ? createDefaultPinPopupBackend() : null))
  const backend = backendProp === undefined ? defaultBackend : backendProp
  const [state, setState] = useState<OpenState | null>(null)
  const open = state && state.userId === userId ? state : null

  const openPinPopup = useCallback(
    (pinId: string, known?: KnownPinFields) => setState({ pinId, userId, known }),
    [userId],
  )
  const closePinPopup = useCallback(() => setState(null), [])
  const value = useMemo<PinPopupApi>(
    () => ({ openPinPopup, closePinPopup, openPinId: open?.pinId ?? null }),
    [openPinPopup, closePinPopup, open?.pinId],
  )

  return (
    <PinPopupBackendContext.Provider value={backend}>
      <PinPopupContext.Provider value={value}>
        {children}
        {open && <PinPopup key={open.pinId} pinId={open.pinId} known={open.known} onClose={closePinPopup} />}
      </PinPopupContext.Provider>
    </PinPopupBackendContext.Provider>
  )
}
