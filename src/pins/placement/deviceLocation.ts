export const locationMessages = {
  denied: 'Location access is blocked. Tap the map to choose a spot, or check the site’s location permissions.',
  unavailable: 'Your device could not find its location. Tap the map to choose a spot or try again.',
  timeout: 'The location request timed out. Tap the map to choose a spot or try again.',
  unsupported: 'This browser does not support location. Tap the map to choose a spot.',
  insecure: 'Location needs HTTPS or localhost. You can still tap the map to choose a spot.',
  outside: 'This location is outside the flat map. Tap the map to choose a spot.',
} as const
export type LocationError = keyof typeof locationMessages
type Result = { position: { latitude: number; longitude: number; accuracy: number | null } } | { error: LocationError }

// MapLibre's flat Mercator map ends here. Do not silently save a different latitude.
const MAX_FLAT_LATITUDE = 85.051129

/** One explicit device reading. Only the chosen coordinates can reach the create form. */
export function requestDeviceLocation(finish: (result: Result) => void): void {
  if (!window.isSecureContext) {
    finish({ error: 'insecure' })
    return
  }
  try {
    const location = navigator.geolocation
    if (typeof location?.getCurrentPosition !== 'function') {
      finish({ error: 'unsupported' })
      return
    }
    location.getCurrentPosition(({ coords }) => {
      const { latitude, longitude, accuracy } = coords
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
          Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
        finish({ error: 'unavailable' })
      } else if (Math.abs(latitude) > MAX_FLAT_LATITUDE) {
        finish({ error: 'outside' })
      } else {
        finish({ position: { latitude, longitude, accuracy: Number.isFinite(accuracy) && accuracy > 0 ? accuracy : null } })
      }
    }, error => {
      finish({ error: error.code === 1 ? 'denied' : error.code === 3 ? 'timeout' : 'unavailable' })
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 })
  } catch (error) {
    finish({ error: error instanceof DOMException && error.name === 'SecurityError' ? 'denied' : 'unavailable' })
  }
}
