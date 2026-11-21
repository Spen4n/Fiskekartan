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
  /** Ordered `species_id`s (at most 15, approved, no duplicates). Sent as `p_species`; omitted means none. */
  species?: number[]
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

// ---------------------------------------------------------------------------
// Species. Species are always referenced by `id` (public.species.species_id, a stable identity
// key), never by free text or by name.
// ---------------------------------------------------------------------------

export interface Species {
  /** `species_id`: the stable key used by pins (`pin_species`) and by every future species field. */
  id: number
  slug: string
  scientificName: string
  nameEn: string
  nameSv: string
  /** Search results only: the language that matched in the register ('en', 'sv', another alias language or 'sci'). */
  matchedLang?: string
  /** Search results only: the name in `matchedLang` (null for a scientific-name match). */
  matchedName?: string | null
}

export interface SpeciesBackend {
  /** All approved species ordered by English name. */
  listSpecies(): Promise<{ species: Species[] | null; error: BackendError | null }>
  /** One approved species, or `species: null` with no error when it does not exist or is not approved. */
  getSpecies(id: number): Promise<{ species: Species | null; error: BackendError | null }>
  /** Prefix search (`search_species` RPC: case and accent insensitive, all languages, at most 10 rows). */
  searchSpecies(query: string): Promise<{ species: Species[] | null; error: BackendError | null }>
  /** Species of one pin in `sort_order`. Row-level security hides the rows of pins the caller cannot see. */
  listPinSpecies(pinId: string): Promise<{ species: Species[] | null; error: BackendError | null }>
}

export interface PinsBackend {
  /** Resolves with the new pin id, or an error (the call never rejects on database errors). */
  createPin(input: NewPinInput): Promise<{ pinId: string | null; error: BackendError | null }>
  /** The caller's own pins, newest first. See `listOwnPins` in client.ts for how "own" is determined. */
  listOwnPins(): Promise<{ pins: OwnPin[] | null; error: BackendError | null }>
}
