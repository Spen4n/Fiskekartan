import { createContext, useContext, useEffect, useState } from 'react'
import type { PinSettingsBackend, PinVisibility } from '../supabase/backend'

export const PinSettingsContext = createContext<PinSettingsBackend | null>(null)

/** Each newly opened form reads the account's current preference, including changes from another device. */
export function usePinVisibilityPreference(userId: string | null) {
  const backend = useContext(PinSettingsContext)
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{
    userId: string; backend: PinSettingsBackend; attempt: number; value: PinVisibility | null
  } | null>(null)

  useEffect(() => {
    if (!userId || !backend) return
    const request = new AbortController()
    const finish = (value: PinVisibility | null) => {
      if (!request.signal.aborted) setResult({ userId, backend, attempt, value })
    }
    backend.readDefaultVisibility(userId, request.signal).then(finish, () => finish(null))
    return () => request.abort()
  }, [userId, backend, attempt])

  const current = result?.userId === userId && result.backend === backend && result.attempt === attempt ? result : null
  return {
    backend,
    value: current?.value ?? null,
    loading: Boolean(userId && backend && !current),
    failed: Boolean(userId && (!backend || current?.value === null)),
    retry: () => setAttempt(n => n + 1),
  }
}
