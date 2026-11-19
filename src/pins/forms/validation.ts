import type { PermitRequired } from '../../supabase/backend'

export const NAME_MAX_LENGTH = 80
export const NAME_MESSAGE = `Enter a place name of 1 to ${NAME_MAX_LENGTH} characters.`
export const PERMIT_MESSAGE = 'Choose whether a fishing permit is required.'

export interface PinFormValues {
  name: string
  permitRequired: PermitRequired | null
}

/** Simple UX checks only; the database enforces the real rules. Returns an error message or null. */
export function validatePinForm(values: PinFormValues): string | null {
  const length = values.name.trim().length
  if (length < 1 || length > NAME_MAX_LENGTH) return NAME_MESSAGE
  if (values.permitRequired === null) return PERMIT_MESSAGE
  return null
}

/** "59.33000° N, 18.06000° E" for display. */
export function formatPosition(latitude: number, longitude: number): string {
  const lat = `${Math.abs(latitude).toFixed(5)}° ${latitude >= 0 ? 'N' : 'S'}`
  const lng = `${Math.abs(longitude).toFixed(5)}° ${longitude >= 0 ? 'E' : 'W'}`
  return `${lat}, ${lng}`
}

/** Brings a map position into the valid database range (the flat map repeats the world). */
export function normalizePosition(lng: number, lat: number): { latitude: number; longitude: number } {
  const longitude =
    lng >= -180 && lng <= 180 ? lng : ((((lng + 180) % 360) + 360) % 360) - 180
  return { latitude: Math.max(-90, Math.min(90, lat)), longitude }
}
