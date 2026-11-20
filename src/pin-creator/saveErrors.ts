import type { BackendError } from '../supabase/backend'

/** Postgres check_violation: the database CHECK `is_valid_pin_design` rejected the design. */
export const CHECK_VIOLATION = '23514'

export const INVALID_DESIGN_MESSAGE = 'This pin design is not valid. Check the shapes, colours and rotations.'

/** A user-facing message for a failed save. */
export function saveErrorMessage(error: BackendError | null | undefined): string {
  switch (error?.code) {
    case CHECK_VIOLATION:
      return 'The database rejected this pin design because it is not valid. Check the shapes, colours and rotations.'
    case 'not_signed_in':
      return 'You need to be signed in to save your pin design.'
    case 'not_found':
      return 'Your saved pin design could not be found, so nothing was saved.'
    default:
      return 'Could not save your pin design. Check your connection and try again.'
  }
}
