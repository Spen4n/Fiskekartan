import MapLibreContainer from './components/MapLibreContainer'

const LIBERTY_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty'

function App() {
  return (
    <MapLibreContainer
      styleUrl={LIBERTY_STYLE_URL}
      initialCenter={[15, 30]}
      initialZoom={1.5}
    />
  )
}

export default App
