import ProfilePanel from './ProfilePanel'
import { useProfileNavigation } from './ProfileNavigationContext'

/**
 * Mounts the profile view for the current navigation target. Placed inside the popup and map
 * providers (see App.tsx) so the panel can open the pin popup and "View on Map".
 */
export default function ProfileHost() {
  const { target, closeProfile, back } = useProfileNavigation()
  if (!target) return null
  const key = target === 'self' ? 'self' : target.userId
  return <ProfilePanel key={key} target={target} onClose={closeProfile} onBack={back} />
}
