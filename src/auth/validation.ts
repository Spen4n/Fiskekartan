// Matches the server rules: accounts migration (handle_new_user) and supabase/config.toml.
export const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,20}$/
export const MIN_PASSWORD_LENGTH = 6
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export const USERNAME_MESSAGE =
  'Username must be 3 to 20 characters: letters, digits and underscore.'
export const PASSWORD_MESSAGE = `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`
export const EMAIL_MESSAGE = 'Enter a valid email address.'

export interface SignUpFields {
  username: string
  email: string
  password: string
}

/** Returns the first problem as a user-facing message, or null when valid. */
export function validateSignUp({ username, email, password }: SignUpFields): string | null {
  if (!USERNAME_PATTERN.test(username)) return USERNAME_MESSAGE
  if (!EMAIL_PATTERN.test(email)) return EMAIL_MESSAGE
  if (password.length < MIN_PASSWORD_LENGTH) return PASSWORD_MESSAGE
  return null
}

export function validateSignIn(email: string, password: string): string | null {
  if (!EMAIL_PATTERN.test(email)) return EMAIL_MESSAGE
  if (password.length === 0) return 'Enter your password.'
  return null
}
