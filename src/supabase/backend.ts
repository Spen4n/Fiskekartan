/**
 * Narrow, mockable view of the Supabase client used by the auth UI.
 * Components depend on this interface only, so tests inject a fake.
 */
export interface AuthUser {
  id: string
  email: string | null
}

export interface BackendError {
  /** supabase-js error code, for example `invalid_credentials`. */
  code?: string
  message?: string
}

export interface SignUpInput {
  email: string
  password: string
  username: string
  emailRedirectTo: string
}

export interface SignUpResult {
  error: BackendError | null
  /** True when sign-up produced a session at once (email confirmation disabled). */
  signedIn: boolean
}

export interface AuthBackend {
  getSession(): Promise<AuthUser | null>
  /** Returns an unsubscribe function. The callback must not call back into the backend synchronously. */
  onAuthStateChange(callback: (user: AuthUser | null) => void): () => void
  signUp(input: SignUpInput): Promise<SignUpResult>
  signIn(email: string, password: string): Promise<{ error: BackendError | null }>
  signOut(): Promise<{ error: BackendError | null }>
  /** Own username from public.profiles (own-select RLS policy). */
  loadOwnUsername(userId: string): Promise<string | null>
}
