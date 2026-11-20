/**
 * Narrow, mockable view of the Supabase client used by the auth UI.
 * Components depend on this interface only, so tests inject a fake.
 */
import type { PinDesign } from '../pin-design/types'

export interface AuthUser {
  id: string
  email: string | null
}

export interface BackendError {
  /** supabase-js error code, for example `invalid_credentials`. */
  code?: string
  message?: string
}

export interface SignUpInput {
  email: string
  password: string
  username: string
  emailRedirectTo: string
}

export interface SignUpResult {
  error: BackendError | null
  /** True when sign-up produced a session at once (email confirmation disabled). */
  signedIn: boolean
}

export interface AuthBackend {
  getSession(): Promise<AuthUser | null>
  /** Returns an unsubscribe function. The callback must not call back into the backend synchronously. */
  onAuthStateChange(callback: (user: AuthUser | null) => void): () => void
  signUp(input: SignUpInput): Promise<SignUpResult>
  signIn(email: string, password: string): Promise<{ error: BackendError | null }>
  signOut(): Promise<{ error: BackendError | null }>
  /** Own username from public.profiles (own-select RLS policy). */
  loadOwnUsername(userId: string): Promise<string | null>
}

// ---------------------------------------------------------------------------
// Pins. Same rule as for auth: components depend on this interface only.
// ---------------------------------------------------------------------------

export type PinVisibility = 'private' | 'public'
export type PermitRequired = 'yes' | 'no' | 'unknown'

/** Arguments of `public.create_pin` that the create form fills in. */
export interface NewPinInput {
  name: string
  latitude: number
  longitude: number
  permitRequired: PermitRequired
  visibility: PinVisibility
}

/** One row of the caller's own pins (columns granted on `public.pins`). */
export interface OwnPin {
  id: string
  name: string
  latitude: number
  longitude: number
  permitRequired: PermitRequired
  visibility: PinVisibility
  /** `favorite` is a private copy of another user's public pin. */
  pinType: 'normal' | 'favorite'
  createdAt: string
}

/**
 * The signed-in user's own pin design (`public.user_pin_designs`, one row per user).
 * Row-level security limits both calls to the caller's own row.
 */
export interface PinDesignBackend {
  /**
   * The stored `design_data` of the caller, unvalidated (the caller validates it), or `null` when
   * there is no row. Never rejects on database errors.
   */
  getOwnDesign(): Promise<{ design: unknown; error: BackendError | null }>
  /**
   * Updates the caller's row. The database CHECK (`is_valid_pin_design`) is the last line of
   * defence; a violation arrives as error code `23514`. Code `not_found` means no row was updated.
   */
  saveOwnDesign(design: PinDesign): Promise<{ error: BackendError | null }>
}

export interface PinsBackend {
  /** Resolves with the new pin id, or an error (the call never rejects on database errors). */
  createPin(input: NewPinInput): Promise<{ pinId: string | null; error: BackendError | null }>
  /** The caller's own pins, newest first. See `listOwnPins` in client.ts for how "own" is determined. */
  listOwnPins(): Promise<{ pins: OwnPin[] | null; error: BackendError | null }>
}
