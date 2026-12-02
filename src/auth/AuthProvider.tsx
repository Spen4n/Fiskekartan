import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { AuthBackend, AuthUser } from '../supabase/backend'
import { createDefaultBackend } from '../supabase/client'
import { clearPinThumbnails } from '../pins/preview/pinThumbnails'
import { AuthContext, type AuthState } from './AuthContext'
import { describeAuthError } from './errors'

export interface AuthProviderProps {
  /** Inject a fake in tests. `null` means "not configured". Defaults to the env-based client. */
  backend?: AuthBackend | null
  children: ReactNode
}

export default function AuthProvider({ backend: backendProp, children }: AuthProviderProps) {
  const [defaultBackend] = useState(() => (backendProp === undefined ? createDefaultBackend() : null))
  const backend = backendProp === undefined ? defaultBackend : backendProp
  const [user, setUser] = useState<AuthUser | null>(null)
  const [loading, setLoading] = useState(backend !== null)
  const [username, setUsername] = useState<{ userId: string; value: string | null } | null>(null)

  useEffect(() => {
    if (!backend) return
    let active = true
    const unsubscribe = backend.onAuthStateChange((next) => {
      if (!active) return
      setUser(next)
      setLoading(false)
    })
    backend
      .getSession()
      .then((restored) => {
        if (!active) return
        // An auth event that already arrived is newer than the stored session.
        setUser((current) => current ?? restored)
        setLoading(false)
      })
      .catch(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
      unsubscribe()
    }
  }, [backend])

  const userId = user?.id ?? null
  useEffect(() => {
    // Cached pin thumbnails may show private designs: drop them when the signed-in user changes or leaves.
    return () => clearPinThumbnails()
  }, [userId])
  useEffect(() => {
    if (!backend || !userId) return
    let active = true
    backend
      .loadOwnUsername(userId)
      .then((value) => {
        if (active) setUsername({ userId, value })
      })
      .catch(() => {
        if (active) setUsername({ userId, value: null })
      })
    return () => {
      active = false
    }
  }, [backend, userId])

  const signIn = useCallback(
    async (email: string, password: string) => {
      if (!backend) return 'Sign-in is not configured.'
      try {
        const { error } = await backend.signIn(email, password)
        return error ? describeAuthError(error) : null
      } catch {
        return describeAuthError({})
      }
    },
    [backend],
  )

  const signUp = useCallback(
    async (name: string, email: string, password: string) => {
      if (!backend) return 'Sign-in is not configured.'
      try {
        const { error } = await backend.signUp({
          email,
          password,
          username: name,
          emailRedirectTo: window.location.origin + import.meta.env.BASE_URL,
        })
        return error ? describeAuthError(error) : null
      } catch {
        return describeAuthError({})
      }
    },
    [backend],
  )

  const signOut = useCallback(async () => {
    if (!backend) return null
    try {
      const { error } = await backend.signOut()
      return error ? describeAuthError(error) : null
    } catch {
      return describeAuthError({})
    }
  }, [backend])

  const value = useMemo<AuthState>(
    () => ({
      configured: backend !== null,
      status: loading ? 'loading' : user ? 'signed-in' : 'signed-out',
      userId: user?.id ?? null,
      email: user?.email ?? null,
      username: username && username.userId === userId ? username.value : null,
      signIn,
      signUp,
      signOut,
    }),
    [backend, loading, user, username, userId, signIn, signUp, signOut],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
