import { setWorkerUrl } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'

// Serve the MapLibre worker from the app's own origin. Runs once at module load,
// and must be imported before the first map is created.
setWorkerUrl(workerUrl)
