import { ModerationProvider } from './moderation/ModerationProvider'
import { useState } from 'react'
import { AuthProvider } from './auth'
import BackgroundScene from './components/BackgroundScene'
import MainMenuOverlay from './components/MainMenuOverlay'
import MapLibreContainer from './components/MapLibreContainer'
import { FullscreenButton, FullscreenProvider } from './fullscreen'
import { useReducedMotion } from './hooks/useReducedMotion'
import { initialGlobeZoom } from './map/initialGlobeZoom'
import OwnDesignProvider from './pin-creator/OwnDesignProvider'
import FavouritesProvider from './pins/favourites/FavouritesProvider'
import FavouritesPanel from './pins/favourites/FavouritesPanel'
import OwnPinsProvider from './pins/OwnPinsProvider'
import PinImagesProvider from './pins/gallery/PinImagesProvider'
import MapDiscovery from './pins/zones/MapDiscovery'
import PinPopupProvider from './pins/popup/PinPopupProvider'
import PlacementStateProvider from './pins/placement/PlacementStateProvider'
import PinTools from './pins/PinTools'
import { FirstFishLanguage } from './species/FishNameLanguage'
import SpeciesProvider from './species/SpeciesProvider'
import MapNavigationProvider, { MapNavigationBridge } from './map/MapNavigationProvider'
import { ProfileBackendContext } from './profile/ProfileBackendContext'
import ProfileHost from './profile/ProfileHost'
import ProfileNavigationProvider from './profile/ProfileNavigationProvider'
import { createDefaultPinSettingsBackend, createDefaultProfileBackend } from './supabase/client'
import { PinSettingsContext } from './pins/usePinVisibilityPreference'

const STYLE_URL = `${import.meta.env.BASE_URL}map-styles/fiskekartan.json`
const INITIAL_CENTER: [number, number] = [15, 30]

function App() {
  const reducedMotion = useReducedMotion()
  const [pinSettings] = useState(createDefaultPinSettingsBackend)
  const [profileBackend] = useState(() => createDefaultProfileBackend())
  // The underwater scene belongs to the globe/main menu; it hides in Map_View.
  const [mapView, setMapView] = useState(false)
  // Sized once from the viewport: 1.5 on desktop, smaller on phones so the globe fits.
  const [initialZoom] = useState(() =>
    initialGlobeZoom(window.innerWidth, window.innerHeight, INITIAL_CENTER[1]),
  )
  return (
    <FullscreenProvider>
    <AuthProvider>
    <ModerationProvider>
      <OwnDesignProvider>
      <OwnPinsProvider>
        <SpeciesProvider>
        <PinImagesProvider>
        <PlacementStateProvider>
        <PinSettingsContext.Provider value={pinSettings}>
        <ProfileBackendContext.Provider value={profileBackend}>
        {/* The profile view is mounted by ProfileHost (inside the popup and map providers). */}
        <ProfileNavigationProvider viewAvailable>
        <MapNavigationProvider>
        <FavouritesProvider>
        <PinPopupProvider>
          <BackgroundScene reducedMotion={reducedMotion} hidden={mapView} />
          <MapLibreContainer
            styleUrl={STYLE_URL}
            initialTheme="archipelago"
            initialCenter={INITIAL_CENTER}
            initialZoom={initialZoom}
            onMapViewChange={setMapView}
          >
            <MapNavigationBridge />
            <PinTools />
            <MapDiscovery />
            {/* After PinLayer so the open Mobile_Menu stacks above the pin info card. */}
            <MainMenuOverlay />
          </MapLibreContainer>
          <ProfileHost />
          <FavouritesPanel />
          <FirstFishLanguage />
          {/* The one global fullscreen control. Last in the DOM, above every modal. */}
          <FullscreenButton />
        </PinPopupProvider>
        </FavouritesProvider>
        </MapNavigationProvider>
        </ProfileNavigationProvider>
        </ProfileBackendContext.Provider>
        </PinSettingsContext.Provider>
        </PlacementStateProvider>
        </PinImagesProvider>
        </SpeciesProvider>
      </OwnPinsProvider>
      </OwnDesignProvider>
    </ModerationProvider>
    </AuthProvider>
    </FullscreenProvider>
  )
}

export default App
