import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useAuth } from '../auth'
import { createDefaultModerationApi } from '../supabase/client'
import { ModerationContext } from './ModerationContext'
import type { Access } from './moderationApi'

export function ModerationProvider({ children }: { children: ReactNode }) {
  const { userId } = useAuth()
  const [api] = useState(createDefaultModerationApi)
  const scope = useMemo(() => ({ user: userId }), [userId])
  const [result, setResult] = useState<{ scope: typeof scope; access: Access } | null>(null)
  const trigger = useRef<() => void>(() => { })
  const refresh = useCallback(() => trigger.current(), [])
  useEffect(() => {
    if (!api || !userId) return
    let request: AbortController | undefined
    let timer: ReturnType<typeof setTimeout>
    let delay = 45_000
    const load = () => {
      clearTimeout(timer)
      request?.abort()
      if (document.hidden) return
      const current = new AbortController()
      request = current
      api.status(current.signal).then(access => {
        if (current.signal.aborted) return
        setResult({ scope, access })
        delay = access.role ? 45_000 : 180_000
      }, () => { if (!current.signal.aborted) setResult(null) }).finally(() => {
        if (!current.signal.aborted) timer = setTimeout(load, delay)
      })
    }
    trigger.current = load
    load()
    document.addEventListener('visibilitychange', load)
    window.addEventListener('focus', load)
    return () => { trigger.current = () => { }; request?.abort(); clearTimeout(timer); document.removeEventListener('visibilitychange', load); window.removeEventListener('focus', load) }
  }, [api, userId, scope])
  return <ModerationContext.Provider value={{ api, access: result?.scope === scope ? result?.access ?? null : null, refresh }}>{children}</ModerationContext.Provider>
}
