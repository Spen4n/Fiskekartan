import BackgroundScene from './components/BackgroundScene'
import MainMenuOverlay from './components/MainMenuOverlay'
import MapLibreContainer from './components/MapLibreContainer'

const STYLE_URL = `${import.meta.env.BASE_URL}map-styles/fiskekartan.json`

function App() {
  return (
    <>
      {/* reducedMotion is wired to the real preference in task 11.1 */}
      <BackgroundScene reducedMotion={false} />
      <MapLibreContainer
        styleUrl={STYLE_URL}
        initialCenter={[15, 30]}
        initialZoom={1.5}
      >
        <MainMenuOverlay />
      </MapLibreContainer>
    </>
  )
}

export default App
