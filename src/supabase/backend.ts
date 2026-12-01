/**
 * Narrow, mockable view of the Supabase client used by the auth UI.
 * Components depend on this interface only, so tests inject a fake.
 */
import type { PinDesign } from '../pin-design/types.ts'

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

export interface PinSettingsBackend {
  readDefaultVisibility(userId: string, signal: AbortSignal): Promise<PinVisibility>
  saveDefaultVisibility(userId: string, visibility: PinVisibility): Promise<void>
}

/** Arguments of `public.create_pin` that the create form fills in. */
export interface NewPinInput {
  name: string
  latitude: number
  longitude: number
  permitRequired: PermitRequired
  permitInfo?: string
  visibility: PinVisibility
  /** Ordered `species_id`s (at most 15, approved, no duplicates). Sent as `p_species`; omitted means none. */
  species?: number[]
  /** Sent as `p_description` (max 2000 characters). Omitted means none. Shown to others if the pin is public. */
  description?: string
  /** Sent as `p_note` (max 5000 characters), stored in `pin_private_notes`. Omitted means none. Owner only. */
  note?: string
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
  /** Self-favourite flag of a Normal_Pin of the caller (`list_own_pins.is_favorite`). */
  isFavorite?: boolean
  /** For a Favorite_Copy: the pin it was copied from (null once the original is gone). */
  originalPinId?: string | null
  /** Favorite_Copies of a Normal_Pin (null for copies). */
  favoriteCount?: number | null
  /** First time a Normal_Pin became public (D-49), null otherwise. */
  publishedAt?: string | null
}

/** Server-side filters of `list_own_pins`. Omitted means `all`. */
export interface OwnPinsFilter {
  visibility?: 'all' | PinVisibility
  type?: 'all' | 'normal' | 'favorite'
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
  readonly catalogue?: import('../species/catalogue.ts').CatalogueReader
  /** All approved species ordered by English name. */
  listSpecies(): Promise<{ species: Species[] | null; error: BackendError | null }>
  /** One approved species, or `species: null` with no error when it does not exist or is not approved. */
  getSpecies(id: number): Promise<{ species: Species | null; error: BackendError | null }>
  /** Prefix search (`search_species` RPC: case and accent insensitive, all languages, at most 10 rows). */
  searchSpecies(query: string): Promise<{ species: Species[] | null; error: BackendError | null }>
  /** Species of one pin in `sort_order`. Row-level security hides the rows of pins the caller cannot see. */
  listPinSpecies(pinId: string): Promise<{ species: Species[] | null; error: BackendError | null }>
}

/** Fields of one pin the popup shows (columns granted on `public.pins`; row-level security applies). */
export interface PinDetails {
  updatedAt: string
  id: string
  name: string
  description: string | null
  permitRequired: PermitRequired
  permitInfo: string | null
  visibility: PinVisibility
  pinType: 'normal' | 'favorite'
  /** Granted columns; the popup uses them for View on Map. */
  latitude?: number
  longitude?: number
}

/** `get_pin_owner_info` row for one pin. `design` is the stored design, unvalidated. */
export interface PinOwnerInfo {
  /** Null for the caller's own favourite copies (frozen snapshot, no username). */
  ownerUsername: string | null
  design: unknown
  isOwn: boolean
  /** Stable owner id (`owner_id`); the key for profile navigation. */
  ownerId?: string | null
  /** Favorite_Copies of a Normal_Pin; null for copies. */
  favoriteCount?: number | null
  publishedAt?: string | null
}

export interface PinEdit {
  editId: string
  expectedUpdatedAt: string
  visibility: PinVisibility
  changes: {
    name?: string
    permit_required?: PermitRequired
    permit_info?: string | null
    description?: string | null
    note?: string | null
    species?: number[]
  }
  removeImages: string[]
  releaseSlots: number[]
  photoSizes: number[]
}

export type EditPhotoSlot = PinImageSlot | { sortOrder: number; state: 'unavailable'; imageId: null }

/** Reads and the delete action of the large pin popup (D-48). Never rejects on database errors. */
export interface PinPopupBackend {
  /** `pin: null` without an error when the pin does not exist or the caller may not see it. */
  getPinDetails(pinId: string): Promise<{ pin: PinDetails | null; error: BackendError | null }>
  /** `info: null` without an error when the RPC returns no row for the pin. */
  getPinOwnerInfo(pinId: string): Promise<{ info: PinOwnerInfo | null; error: BackendError | null }>
  /** Own private note (owner-only RLS). `note: null` when there is none. */
  getPrivateNote(pinId: string): Promise<{ note: string | null; error: BackendError | null }>
  /** `delete_own_pin(uuid)` (D-41). */
  deletePin(pinId: string): Promise<{ error: BackendError | null }>
  /** One atomic edit. Returned IDs are the reservations in file-selection order. */
  savePinEdit(pinId: string, edit: PinEdit): Promise<{ imageIds: string[] | null; error: BackendError | null }>
  listEditPhotos(pinId: string): Promise<{ slots: EditPhotoSlot[] | null; error: BackendError | null }>
}

export interface PinsBackend {
  /** Resolves with the new pin id, or an error (the call never rejects on database errors). */
  createPin(input: NewPinInput): Promise<{ pinId: string | null; error: BackendError | null }>
  /** The caller's own pins (private and public, normal and favourite copies), via `list_own_pins`. */
  listOwnPins(filter?: OwnPinsFilter): Promise<{ pins: OwnPin[] | null; error: BackendError | null }>
  /** `set_pin_visibility`: the only path for visibility changes. Never rejects on database errors. */
  setPinVisibility(pinId: string, visibility: PinVisibility): Promise<{ error: BackendError | null }>
}

// ---------------------------------------------------------------------------
// Pin images (upload pipeline, accounts-and-pins task 26.6 stage 1).
// ---------------------------------------------------------------------------

/** What `request-upload` returns: a reserved slot and a signed upload token for the raw file. */
export interface UploadTicket {
  imageId: string
  sortOrder: number
  path: string
  token: string
}

/** One slot of a pin as the caller may see it: `reserved` is the owner's own upload in progress. */
export interface PinImageSlot {
  imageId: string
  sortOrder: number
  state: 'reserved' | 'active'
}

export interface PinImagesBackend {
  /** Edge Function `request-upload`. `error.code` is the function's error code (for example `image_limit_reached`). */
  requestUpload(
    pinId: string,
    contentType: string,
    byteSize: number,
    reservedImageId?: string,
  ): Promise<{ ticket: UploadTicket | null; error: BackendError | null }>
  /** Uploads the (already downscaled) file to `uploads-raw` with the signed token. */
  uploadRaw(ticket: UploadTicket, file: Blob): Promise<{ error: BackendError | null }>
  /** Edge Function `process-upload`: the HTTP status and parsed body. Throws on network errors. */
  processUpload(imageId: string): Promise<{ status: number; body: unknown }>
  /** Slots of a pin ordered by `sort_order` (row-level security applies). */
  listPinImages(pinId: string): Promise<{ slots: PinImageSlot[] | null; error: BackendError | null }>
  /**
   * Signed read URLs (valid 10 minutes) for active images, by image id, fetched with ONE
   * `createSignedUrls` call. Images the caller cannot read are missing from the result.
   */
  getImageUrls(imageIds: string[]): Promise<{ urls: Record<string, string> | null; error: BackendError | null }>
}

// ---------------------------------------------------------------------------
// Profiles (mission M2). Everything is keyed by the stable user id; the username is only the entry key
// of `get_public_profile`. There is no read of a profile by user id (see useProfileData).
// ---------------------------------------------------------------------------

export interface PublicProfile {
  userId: string
  username: string
  /** Stored design, unvalidated. */
  design: unknown
}

/** A public Normal_Pin of a profile. `popularity` is its favourite count. */
export interface ProfilePin {
  id: string
  name: string
  latitude: number
  longitude: number
  createdAt: string
  publishedAt: string
  popularity: number
}

/** Keyset of `list_profile_pins` ('published' sort). */
export interface ProfilePinsPage {
  limit: number
  afterPublishedAt?: string | null
  afterPinId?: string | null
}

/** Keyset of the image listings: `(pin_id, sort_order)`. */
export interface ProfileImagesPage {
  limit: number
  afterPinId?: string | null
  afterSortOrder?: number | null
}

export interface ProfileImage {
  imageId: string
  pinId: string
  pinName: string
  /** Own images only. */
  pinType?: 'normal' | 'favorite'
  sortOrder: number
  storagePath: string
  /** Signed read URL (600 s) from one batch call per page; null when it could not be signed. */
  url: string | null
}

export interface ProfileBackend {
  /** Exact username lookup; `profile: null` without an error when there is no visitable profile. */
  getPublicProfileByUsername(username: string): Promise<{ profile: PublicProfile | null; error: BackendError | null }>
  /** By stable user id (same data and rules as the username lookup); `profile: null` when not visitable. */
  getPublicProfileById(userId: string): Promise<{ profile: PublicProfile | null; error: BackendError | null }>
  getProfileFavoriteTotal(userId: string): Promise<{ total: number | null; error: BackendError | null }>
  /** 'popular': use limit 3 for the top three. 'published': oldest first with keyset. */
  listProfilePins(
    userId: string,
    sort: 'popular' | 'published',
    page: ProfilePinsPage,
  ): Promise<{ pins: ProfilePin[] | null; error: BackendError | null }>
  listProfileImages(userId: string, page: ProfileImagesPage): Promise<{ images: ProfileImage[] | null; error: BackendError | null }>
  /** The caller's own images (private, public, copies). Signed in only. */
  listOwnImages(page: ProfileImagesPage): Promise<{ images: ProfileImage[] | null; error: BackendError | null }>
}
