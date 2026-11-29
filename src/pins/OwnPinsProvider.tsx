import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useAuth } from '../auth'
import { createDefaultPinsBackend } from '../supabase/client'
import type { OwnPin, PinsBackend } from './api'
import { OwnPinsContext, type OwnPinsState } from './OwnPinsContext'

export interface OwnPinsProviderProps {
  /** Inject a fake in tests. `null` means "not configured". Defaults to the env-based client. */
  backend?: PinsBackend | null
  children: ReactNode
}

interface Loaded {
  userId: string
  pins: OwnPin[]
  failed: boolean
}

/**
 * Holds the signed-in user's own pins. The list is keyed by user id: after sign-out or a user
 * change it reads as empty at once, and responses that belong to an earlier user or an earlier
 * request are discarded (generation counter).
 */
export default function OwnPinsProvider({ backend: backendProp, children }: OwnPinsProviderProps) {
  const { userId } = useAuth()
  const [defaultBackend] = useState(() => (backendProp === undefined ? createDefaultPinsBackend() : null))
  const backend = backendProp === undefined ? defaultBackend : backendProp
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const generation = useRef(0)
  const requested = useRef<(() => void) | null>(null)
  const [revision, setRevision] = useState(0)

  const load = useCallback(() => {
    if (!backend || !userId) return
    const mine = ++generation.current
    const apply = (pins: OwnPin[] | null) => {
      if (mine !== generation.current) return
      setLoaded((previous) => {
        const kept = previous && previous.userId === userId ? previous.pins : []
        return { userId, pins: pins ?? kept, failed: pins === null }
      })
    }
    backend.listOwnPins().then(
      (result) => apply(result.error ? null : result.pins),
      () => apply(null),
    )
  }, [backend, userId])

  const ensureList = useCallback(() => {
    if (!userId || !backend || requested.current === load) return
    requested.current = load
    load()
  }, [backend, userId, load])

  useEffect(() => {
    const counter = generation
    return () => {
      // Invalidates any request still in flight for the previous user.
      counter.current++
      if (requested.current === load) requested.current = null
    }
  }, [load])

  const reload = useCallback(() => {
    setRevision(n => n + 1)
    if (requested.current === load) load()
  }, [load])

  const current = loaded && loaded.userId === userId ? loaded : null
  const value = useMemo<OwnPinsState>(
    () => ({
      backend,
      pins: current ? current.pins : [],
      status: !userId ? 'idle' : !current ? 'loading' : current.failed ? 'error' : 'ready',
      ensureList, reload, revision,
    }),
    [backend, current, userId, ensureList, reload, revision],
  )

  return <OwnPinsContext.Provider value={value}>{children}</OwnPinsContext.Provider>
}
