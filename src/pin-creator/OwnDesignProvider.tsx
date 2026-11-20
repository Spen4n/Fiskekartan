import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useAuth } from '../auth'
import { FLOTET_V1 } from '../pin-design/defaults'
import type { PinDesign } from '../pin-design/types'
import { validatePinDesign } from '../pin-design/validatePinDesign'
import type { PinDesignBackend } from '../supabase/backend'
import { createDefaultPinDesignBackend } from '../supabase/client'
import { OwnDesignContext, type OwnDesignState } from './OwnDesignContext'
import { INVALID_DESIGN_MESSAGE, saveErrorMessage } from './saveErrors'

export interface OwnDesignProviderProps {
  /** Inject a fake in tests. `null` means "not configured". Defaults to the env-based client. */
  backend?: PinDesignBackend | null
  children: ReactNode
}

interface Loaded {
  userId: string
  design: PinDesign
  failed: boolean
}

/**
 * Holds the signed-in user's own pin design. It is keyed by user id: after sign-out or a user change
 * it reads as Flötet at once, and a response that belongs to an earlier user or request is discarded
 * (generation counter, like OwnPinsProvider). A stored design is validated on read; a missing or
 * invalid one falls back to Flötet. After a successful save the new design shows immediately.
 */
export default function OwnDesignProvider({ backend: backendProp, children }: OwnDesignProviderProps) {
  const { userId } = useAuth()
  const [defaultBackend] = useState(() => (backendProp === undefined ? createDefaultPinDesignBackend() : null))
  const backend = backendProp === undefined ? defaultBackend : backendProp
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const generation = useRef(0)
  const currentUser = useRef<string | null>(userId)

  useEffect(() => {
    const counter = generation
    currentUser.current = userId
    if (!backend || !userId) return
    const mine = ++counter.current
    const apply = (design: PinDesign, failed: boolean) => {
      if (mine !== counter.current) return
      setLoaded({ userId, design, failed })
    }
    backend.getOwnDesign().then(
      (result) => {
        if (result.error) return apply(FLOTET_V1, true)
        const checked = result.design === null ? null : validatePinDesign(result.design)
        apply(checked && checked.ok ? checked.value : FLOTET_V1, false)
      },
      () => apply(FLOTET_V1, true),
    )
    return () => {
      // Invalidates any request still in flight for the previous user.
      counter.current++
    }
  }, [backend, userId])

  const save = useCallback(
    async (design: PinDesign): Promise<string | null> => {
      const checked = validatePinDesign(design)
      if (!checked.ok) return INVALID_DESIGN_MESSAGE
      if (!backend || !userId) return 'You need to be signed in to save your pin design.'
      const owner = userId
      const result = await backend.saveOwnDesign(checked.value).catch(() => null)
      if (!result) return saveErrorMessage(null)
      if (result.error) return saveErrorMessage(result.error)
      // The user may have changed while the request was in flight; the new user's design is unaffected.
      if (currentUser.current === owner) {
        // A load that is still in flight would overwrite the saved design with older data.
        generation.current++
        setLoaded({ userId: owner, design: checked.value, failed: false })
      }
      return null
    },
    [backend, userId],
  )

  const current = loaded && loaded.userId === userId ? loaded : null
  const value = useMemo<OwnDesignState>(
    () => ({
      backend,
      design: current ? current.design : FLOTET_V1,
      status: !userId || !backend ? 'idle' : !current ? 'loading' : current.failed ? 'error' : 'ready',
      save,
    }),
    [backend, current, userId, save],
  )

  return <OwnDesignContext.Provider value={value}>{children}</OwnDesignContext.Provider>
}
