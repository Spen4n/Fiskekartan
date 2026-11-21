import { createContext, useContext } from 'react'

/** What the profile view shows. `self` is the signed-in user's own profile. */
export type ProfileTarget = 'self' | { userId: string; username?: string | null }

export interface ProfileNavigationApi {
  /**
   * True only when a profile view is registered (M3). Callers render no profile link while false,
   * so no link ever points at nothing.
   */
  profileViewAvailable: boolean
  /** The profile on screen, or null. */
  target: ProfileTarget | null
  /** By stable user id; `usernameHint` is the only way to read the design of another user (see useProfileData). */
  openProfile(userId: string, usernameHint?: string | null): void
  /** Signed in only. */
  openOwnProfile(): void
  /** Leaves the profile view entirely and returns to the view underneath (map or main menu). */
  closeProfile(): void
  /** One step back through profiles opened from each other; closes the view from the first one. */
  back(): void
}

export const ProfileNavigationContext = createContext<ProfileNavigationApi>({
  profileViewAvailable: false,
  target: null,
  openProfile: () => {},
  openOwnProfile: () => {},
  closeProfile: () => {},
  back: () => {},
})

export function useProfileNavigation(): ProfileNavigationApi {
  return useContext(ProfileNavigationContext)
}
