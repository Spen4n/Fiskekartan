import { createContext, useContext } from 'react'
import type { ProfileBackend } from '../supabase/backend'

/** The profile backend, or null when Supabase is not configured. */
export const ProfileBackendContext = createContext<ProfileBackend | null>(null)

export function useProfileBackend(): ProfileBackend | null {
  return useContext(ProfileBackendContext)
}
