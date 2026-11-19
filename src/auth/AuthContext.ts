import { createContext, useContext } from 'react'

export type AuthStatus = 'loading' | 'signed-out' | 'signed-in'

export interface AuthState {
  /** False when the Supabase environment variables are missing. */
  configured: boolean
  status: AuthStatus
  /** Id of the signed-in user, used to key user-specific data. Null when signed out. */
  userId: string | null
  email: string | null
  /** Own username, or null while loading or if it could not be read. */
  username: string | null
  /** Resolves to an error message, or null on success. */
  signIn(email: string, password: string): Promise<string | null>
  /** Resolves to an error message, or null on success. */
  signUp(username: string, email: string, password: string): Promise<string | null>
  signOut(): Promise<string | null>
}

const notConfigured: AuthState = {
  configured: false,
  status: 'signed-out',
  userId: null,
  email: null,
  username: null,
  signIn: async () => 'Sign-in is not configured.',
  signUp: async () => 'Sign-in is not configured.',
  signOut: async () => null,
}

export const AuthContext = createContext<AuthState>(notConfigured)

export function useAuth(): AuthState {
  return useContext(AuthContext)
}
