import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { useAuth } from '../auth'
import { ProfileNavigationContext, type ProfileNavigationApi, type ProfileTarget } from './ProfileNavigationContext'

export interface ProfileNavigationProviderProps {
  /**
   * The profile view (registered by M3). While it is missing, `profileViewAvailable` is false and
   * every open call is ignored.
   */
  renderView?: (props: { target: ProfileTarget; onClose: () => void; onBack: () => void }) => ReactNode
  /**
   * The view is mounted elsewhere (a `ProfileHost` placed inside the popup and map providers, which
   * `renderView` output cannot reach because it renders beside `children`). Makes links available.
   */
  viewAvailable?: boolean
  children: ReactNode
}

interface Stack {
  userId: string | null
  targets: ProfileTarget[]
}

/**
 * Keeps which profile is open and the profiles it was reached from. Plain state, no router. The stack
 * belongs to the user who opened it: after sign-out or a user change it reads as empty at once.
 */
export default function ProfileNavigationProvider({ renderView, viewAvailable, children }: ProfileNavigationProviderProps) {
  const { userId } = useAuth()
  const [stack, setStack] = useState<Stack>({ userId: null, targets: [] })
  const targets = stack.userId === userId ? stack.targets : []
  const available = Boolean(renderView) || Boolean(viewAvailable)

  const push = useCallback(
    (target: ProfileTarget) => {
      if (!available) return
      setStack((previous) => ({ userId, targets: previous.userId === userId ? [...previous.targets, target] : [target] }))
    },
    [available, userId],
  )
  const openProfile = useCallback(
    (id: string, usernameHint?: string | null) => push({ userId: id, username: usernameHint ?? null }),
    [push],
  )
  const openOwnProfile = useCallback(() => {
    if (userId) push('self')
  }, [push, userId])
  const closeProfile = useCallback(() => setStack({ userId: null, targets: [] }), [])
  const back = useCallback(
    () => setStack((previous) => ({ ...previous, targets: previous.targets.slice(0, -1) })),
    [],
  )

  const target = targets.length > 0 ? targets[targets.length - 1] : null
  const value = useMemo<ProfileNavigationApi>(
    () => ({ profileViewAvailable: available, target, openProfile, openOwnProfile, closeProfile, back }),
    [available, target, openProfile, openOwnProfile, closeProfile, back],
  )

  return (
    <ProfileNavigationContext.Provider value={value}>
      {children}
      {renderView && target && renderView({ target, onClose: closeProfile, onBack: back })}
    </ProfileNavigationContext.Provider>
  )
}
