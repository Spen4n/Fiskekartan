import { useMapContext } from './MapContext'
import Sidebar from './Sidebar'
import MainMenuItems from './MainMenuItems'
import { ContinentShortcut } from './ContinentShortcut'
import MenuPlaceholders from './MenuPlaceholders'

export default function MainMenuOverlay() {
  const { map, mapView } = useMapContext()
  return (
    <>
      {/* reducedMotion is wired to the real preference in task 11.1 */}
      <Sidebar mapView={mapView} reducedMotion={false}>
        <MainMenuItems />
        <ContinentShortcut map={map} />
      </Sidebar>
      {/* Hidden in Map_View. Task 10.1 (RightPanels) adds the slide animation. */}
      {!mapView && <MenuPlaceholders />}
    </>
  )
}
