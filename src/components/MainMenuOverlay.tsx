import { useCallback, useEffect, useState } from 'react'
import { AuthPanel, useAuth } from '../auth'
import { useProfileNavigation } from '../profile/ProfileNavigationContext'
import { useFavourites } from '../pins/favourites/FavouritesContext'
import FishCompendium from '../species/FishCompendium'
import { useMapContext } from './MapContext'
import Sidebar from './Sidebar'
import MainMenuItems, { type MainMenuItemId } from './MainMenuItems'
import { ContinentShortcut } from './ContinentShortcut'
import MenuPlaceholders from './MenuPlaceholders'
import MobileMenu from './MobileMenu'
import { useIsMobile } from '../hooks/useIsMobile'

export default function MainMenuOverlay() {
  const { map, mapView } = useMapContext()
  const isMobile = useIsMobile()
  const [profileOpen, setProfileOpen] = useState(false)
  const [compendiumOpen, setCompendiumOpen] = useState(false)
  const closeProfile = useCallback(() => setProfileOpen(false), [])
  const { openList, closeList } = useFavourites()
  const auth = useAuth()
  const signedIn = auth.status === 'signed-in'
  const { profileViewAvailable, openOwnProfile } = useProfileNavigation()
  // Signed in: My Profile is the profile view. Guests (and a sign-in in progress) get the AuthPanel,
  // which hands over to the profile view as soon as the user is signed in.
  useEffect(() => {
    if (profileOpen && signedIn && profileViewAvailable) {
      setProfileOpen(false)
      openOwnProfile()
    }
  }, [profileOpen, signedIn, profileViewAvailable, openOwnProfile])
  const closeCompendium = useCallback(() => setCompendiumOpen(false), [])
  // Shared by the Sidebar (desktop, Main_Menu and Map_View) and the Mobile_Menu.
  const onSelect = (id: MainMenuItemId) => {
    if (id === 'my-favourites' && signedIn) {
      setProfileOpen(false)
      setCompendiumOpen(false)
      openList()
      return
    }
    closeList()
    if (id === 'my-profile') {
      setCompendiumOpen(false)
      setProfileOpen(true)
    } else if (id === 'fish-compendium') {
      setProfileOpen(false)
      setCompendiumOpen(true)
    }
  }
  return (
    <>
      {/* reducedMotion is wired to the real preference in task 11.1 */}
      <Sidebar mapView={mapView} reducedMotion={false}>
        <MainMenuItems onSelect={onSelect} />
        <ContinentShortcut map={map} />
      </Sidebar>
      <MobileMenu mapView={mapView} onSelect={onSelect} />
      {/* On mobile the profile stays reachable in Map_View through the Mobile_Menu. */}
      {profileOpen && (!mapView || isMobile) && <AuthPanel onClose={closeProfile} />}
      {/* Works for guests, in Main_Menu and in Map_View. */}
      {compendiumOpen && <FishCompendium onClose={closeCompendium} />}
      {/* Hidden in Map_View. Task 10.1 (RightPanels) adds the slide animation. */}
      {!mapView && <MenuPlaceholders />}
    </>
  )
}
