import type { BackendError } from '../supabase/backend'
import { PASSWORD_MESSAGE, USERNAME_MESSAGE } from './validation'

/** Maps supabase-js / database errors to clear English messages. */
export function describeAuthError(error: BackendError): string {
  const code = (error.code ?? '').toLowerCase()
  const text = `${code} ${error.message ?? ''}`.toLowerCase()
  if (code === 'invalid_credentials' || text.includes('invalid login credentials')) {
    return 'Incorrect email or password.'
  }
  if (code === 'email_not_confirmed' || text.includes('email not confirmed')) {
    return 'Your email address is not confirmed yet. Check your email for the confirmation link.'
  }
  if (text.includes('username_taken') || text.includes('fk011')) {
    return 'That username is already taken.'
  }
  if (text.includes('invalid_username') || text.includes('fk013')) return USERNAME_MESSAGE
  // The API reports username_taken / invalid_username from the sign-up trigger only as this generic 500.
  // Format is checked on the client first, so a taken username is the likely cause.
  if (text.includes('database error saving new user')) {
    return 'That username is already taken, or the account could not be created. Try a different username.'
  }
  if (code === 'weak_password') return PASSWORD_MESSAGE
  if (code === 'user_already_exists' || code === 'email_exists') {
    return 'An account with this email already exists. Try signing in.'
  }
  if (code.startsWith('over_') || code === 'too_many_requests') {
    return 'Too many attempts. Wait a moment and try again.'
  }
  return 'Something went wrong. Please try again.'
}

