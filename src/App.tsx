import { useState } from 'react'
import { AuthProvider } from './auth'
import BackgroundScene from './components/BackgroundScene'
import MainMenuOverlay from './components/MainMenuOverlay'
import MapLibreContainer from './components/MapLibreContainer'
import OwnPinsProvider from './pins/OwnPinsProvider'
import PinTools from './pins/PinTools'

const STYLE_URL = `${import.meta.env.BASE_URL}map-styles/fiskekartan.json`

function App() {
  // The underwater scene belongs to the globe/main menu; it hides in Map_View.
  const [mapView, setMapView] = useState(false)
  return (
    <AuthProvider>
      <OwnPinsProvider>
        {/* reducedMotion is wired to the real preference in task 11.1 */}
        <BackgroundScene reducedMotion={false} hidden={mapView} />
        <MapLibreContainer
          styleUrl={STYLE_URL}
          initialTheme="archipelago"
          initialCenter={[15, 30]}
          initialZoom={1.5}
          onMapViewChange={setMapView}
        >
          <MainMenuOverlay />
          <PinTools />
        </MapLibreContainer>
      </OwnPinsProvider>
    </AuthProvider>
  )
}

export default App

