import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js'
import type { AuthBackend, AuthUser } from './backend'

/**
 * Only the public URL and the publishable (anon) key are ever used in the browser.
 * No service-role or secret key is referenced anywhere in the web client.
 */
export function createSupabaseClient(url: string, publishableKey: string): SupabaseClient {
  return createClient(url, publishableKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  })
}

function toUser(session: Session | null): AuthUser | null {
  return session ? { id: session.user.id, email: session.user.email ?? null } : null
}

export function createSupabaseBackend(client: SupabaseClient): AuthBackend {
  return {
    async getSession() {
      const { data } = await client.auth.getSession()
      return toUser(data.session)
    },
    onAuthStateChange(callback) {
      const { data } = client.auth.onAuthStateChange((_event, session) => {
        callback(toUser(session))
      })
      return () => data.subscription.unsubscribe()
    },
    async signUp({ email, password, username, emailRedirectTo }) {
      const { data, error } = await client.auth.signUp({
        email,
        password,
        options: { data: { username }, emailRedirectTo },
      })
      return {
        error: error ? { code: error.code, message: error.message } : null,
        signedIn: !error && data.session !== null,
      }
    },
    async signIn(email, password) {
      const { error } = await client.auth.signInWithPassword({ email, password })
      return { error: error ? { code: error.code, message: error.message } : null }
    },
    async signOut() {
      const { error } = await client.auth.signOut()
      return { error: error ? { code: error.code, message: error.message } : null }
    },
    async loadOwnUsername(userId) {
      const { data, error } = await client
        .from('profiles')
        .select('username')
        .eq('user_id', userId)
        .maybeSingle()
      if (error || !data) return null
      return (data as { username: string }).username
    },
  }
}

/** Returns null when the environment is not configured; the app then runs without sign-in. */
export function createBackendFromEnv(
  url: string | undefined,
  publishableKey: string | undefined,
): AuthBackend | null {
  if (!url || !publishableKey) return null
  return createSupabaseBackend(createSupabaseClient(url, publishableKey))
}

export function createDefaultBackend(): AuthBackend | null {
  return createBackendFromEnv(
    import.meta.env.VITE_SUPABASE_URL,
    import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  )
}
