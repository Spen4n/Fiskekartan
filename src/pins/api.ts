/**
 * Pins data access seen by the UI. The implementation lives in src/supabase/client.ts
 * (`createSupabasePinsBackend`) on the shared Supabase client; tests inject a fake.
 */
import type { BackendError } from '../supabase/backend'

export type {
  NewPinInput,
  OwnPin,
  PermitRequired,
  PinVisibility,
  PinsBackend,
} from '../supabase/backend'

export const QUOTA_MESSAGE = 'You have reached the limit for new fishing spots. Try again later.'
export const RESTRICTED_AREA_MESSAGE =
  "Public fishing spots can't be placed in this restricted area. You can keep the spot private."
export const SESSION_MESSAGE = 'Your session has expired or you are signed out. Sign in and try again.'
export const INVALID_INPUT_MESSAGE = "Some details aren't valid. Check the form and try again."
export const TEXT_TOO_LONG_MESSAGE =
  'The description or private notes are too long. Shorten the text and try again.'
export const TOO_MANY_SPECIES_MESSAGE = 'You can add up to 15 species.'
export const INVALID_SPECIES_MESSAGE =
  "One of the selected fish species isn't available. Remove it and try again."
export const GENERIC_PIN_ERROR_MESSAGE =
  "The fishing spot couldn't be saved. Check your connection and try again."

/** Maps database and network errors (docs/error-codes.md) to English messages. Raw messages are never shown. */
export function describePinError(error: BackendError | null | undefined): string {
  const code = (error?.code ?? '').toLowerCase()
  const text = `${code} ${error?.message ?? ''}`.toLowerCase()
  if (text.includes('edit_conflict') || text.includes('image_not_found')) return 'This spot or its photo slots changed. Close and reload the saved spot before editing again.'
  if (text.includes('uploads_pending')) return 'Finish or remove pending uploads before making the spot public.'
  if (code === 'fk005' || text.includes('image_limit_reached')) return 'The spot has room for 7 photos. Check the occupied slots.'
  if (code === 'fk002' || text.includes('not_owner')) return 'Only the owner can change this fishing spot.'
  if (text.includes('too_many_species')) return TOO_MANY_SPECIES_MESSAGE
  if (text.includes('unknown_species') || text.includes('duplicate_species')) return INVALID_SPECIES_MESSAGE
  if (code === 'fk001' || text.includes('quota_exceeded')) return QUOTA_MESSAGE
  if (code === 'fk003' || text.includes('restricted_area')) return RESTRICTED_AREA_MESSAGE
  if (
    code === '28000' ||
    text.includes('not_authenticated') ||
    text.includes('jwt') ||
    code === 'pgrst301'
  ) {
    return SESSION_MESSAGE
  }
  if (code === '23514' && text.includes('permit_info')) return 'Fishing permit information is limited to 500 characters.'
  if (code === '23514' && (text.includes('description') || text.includes('note'))) {
    return TEXT_TOO_LONG_MESSAGE
  }
  if (code === '22023' || code === '23514' || text.includes('invalid_visibility')) {
    return INVALID_INPUT_MESSAGE
  }
  return GENERIC_PIN_ERROR_MESSAGE
}
