import { useCallback, useEffect, useState } from 'react'
import Administration from '../moderation/Administration'
import Authenticator from '../moderation/Authenticator'
import ModDialog from '../moderation/ModDialog'
import { useModeration } from '../moderation/ModerationContext'
import { tr } from '../moderation/labels'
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
  const {api,access,refresh}=useModeration()
  const [staffWindow,setStaffWindow]=useState<{user:string;view:'admin'|'factor'}|null>(null)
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
    if ((id==='administration' && access?.role || id==='options') && auth.userId && api) {
      setProfileOpen(false)
      setCompendiumOpen(false)
      closeList()
      setStaffWindow({user:auth.userId,view:id==='administration'?'admin':'factor'})
      return
    }
    setStaffWindow(null)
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
      {staffWindow?.user===auth.userId && auth.userId && api && (staffWindow?.view==='admin' && access?.role ?
        <Administration key={auth.userId} close={()=>setStaffWindow(null)} /> : staffWindow?.view==='factor' ?
        <ModDialog title={tr('Authenticator','Autentiseringsapp')} close={()=>setStaffWindow(null)}>
          <Authenticator key={auth.userId} api={api} onVerified={()=>{refresh();setStaffWindow(null)}} />
        </ModDialog> : null)}
      {/* Works for guests, in Main_Menu and in Map_View. */}
      {compendiumOpen && <FishCompendium onClose={closeCompendium} />}
      {/* Hidden in Map_View. Task 10.1 (RightPanels) adds the slide animation. */}
      {!mapView && <MenuPlaceholders />}
    </>
  )
}
