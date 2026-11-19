import { useCallback, useState } from 'react'
import { AuthPanel } from '../auth'
import { useMapContext } from './MapContext'
import Sidebar from './Sidebar'
import MainMenuItems from './MainMenuItems'
import { ContinentShortcut } from './ContinentShortcut'
import MenuPlaceholders from './MenuPlaceholders'

export default function MainMenuOverlay() {
  const { map, mapView } = useMapContext()
  const [profileOpen, setProfileOpen] = useState(false)
  const closeProfile = useCallback(() => setProfileOpen(false), [])
  return (
    <>
      {/* reducedMotion is wired to the real preference in task 11.1 */}
      <Sidebar mapView={mapView} reducedMotion={false}>
        <MainMenuItems onSelect={(id) => id === 'my-profile' && setProfileOpen(true)} />
        <ContinentShortcut map={map} />
      </Sidebar>
      {profileOpen && !mapView && <AuthPanel onClose={closeProfile} />}
      {/* Hidden in Map_View. Task 10.1 (RightPanels) adds the slide animation. */}
      {!mapView && <MenuPlaceholders />}
    </>
  )
}

