import { createCatalogueReader } from '../species/catalogue'
import { createModerationApi } from '../moderation/moderationApi'
import { createFavouritesBackend } from '../pins/favourites/favouritesApi'
import { createSupabasePinSettingsBackend } from '../pins/pinSettingsApi'
import { createMapZonesBackend } from '../pins/zones/mapZonesApi'
import { createClient, FunctionsHttpError, type Session, type SupabaseClient } from '@supabase/supabase-js'
import type {
  AuthBackend,
  AuthUser,
  BackendError,
  EditPhotoSlot,
  PermitRequired,
  PinDesignBackend,
  PinImagesBackend,
  PinPopupBackend,
  PinSettingsBackend,
  PinVisibility,
  PinsBackend,
  ProfileBackend,
  ProfileImage,
  Species,
  SpeciesBackend,
} from './backend'

/**
 * Only the public URL and the publishable (anon) key are ever used in the browser.
 * No service-role or secret key is referenced anywhere in the web client.
 */
export function createSupabaseClient(url: string, publishableKey: string): SupabaseClient {
  return createClient(url, publishableKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  })
}

function toUser(session: Session | null): AuthUser | null {
  return session ? { id: session.user.id, email: session.user.email ?? null } : null
}

export function createSupabaseBackend(client: SupabaseClient): AuthBackend {
  return {
    async getSession() {
      const { data } = await client.auth.getSession()
      return toUser(data.session)
    },
    onAuthStateChange(callback) {
      const { data } = client.auth.onAuthStateChange((_event, session) => {
        callback(toUser(session))
      })
      return () => data.subscription.unsubscribe()
    },
    async signUp({ email, password, username, emailRedirectTo }) {
      const { data, error } = await client.auth.signUp({
        email,
        password,
        options: { data: { username }, emailRedirectTo },
      })
      return {
        error: error ? { code: error.code, message: error.message } : null,
        signedIn: !error && data.session !== null,
      }
    },
    async signIn(email, password) {
      const { error } = await client.auth.signInWithPassword({ email, password })
      return { error: error ? { code: error.code, message: error.message } : null }
    },
    async signOut() {
      const { error } = await client.auth.signOut()
      return { error: error ? { code: error.code, message: error.message } : null }
    },
    async loadOwnUsername(userId) {
      const { data, error } = await client
        .from('profiles')
        .select('username')
        .eq('user_id', userId)
        .maybeSingle()
      if (error || !data) return null
      return (data as { username: string }).username
    },
  }
}

/** Returns null when the environment is not configured; the app then runs without sign-in. */
export function createBackendFromEnv(
  url: string | undefined,
  publishableKey: string | undefined,
): AuthBackend | null {
  if (!url || !publishableKey) return null
  return createSupabaseBackend(createSupabaseClient(url, publishableKey))
}

function toBackendError(error: { code?: string; message?: string }): BackendError {
  return { code: error.code, message: error.message }
}

/**
 * Pins backend on the same client as auth, so the signed-in session is shared.
 * `create_pin` is the only write path (quota and restricted-area rules live in it).
 */
export function createSupabasePinsBackend(client: SupabaseClient): PinsBackend {
  return {
    async createPin(input) {
      const { data, error } = await client.rpc('create_pin', {
        p_name: input.name,
        p_latitude: input.latitude,
        p_longitude: input.longitude,
        p_permit_required: input.permitRequired,
        p_permit_info: input.permitInfo ?? null,
        p_visibility: input.visibility,
        p_species: input.species ?? [],
        p_description: input.description ?? null,
        p_note: input.note ?? null,
      })
      if (error) return { pinId: null, error: toBackendError(error) }
      return { pinId: typeof data === 'string' ? data : null, error: null }
    },
    async listOwnPins(filter) {
      // `pins.owner_id` is not granted to API roles, so "own" cannot be filtered by column.
      // `list_own_pins` (security definer) returns the caller's own pins, public and private,
      // keyset-paginated by pin_id (at most 500 per page).
      const rows: OwnPinRow[] = []
      let after: string | null = null
      for (let page = 0; page < MAX_OWN_PIN_PAGES; page++) {
        const { data, error } = await client.rpc('list_own_pins', {
          p_limit: OWN_PINS_PAGE,
          p_after: after,
          p_visibility: filter?.visibility ?? 'all',
          p_type: filter?.type ?? 'all',
        })
        if (error) return { pins: null, error: toBackendError(error) }
        const batch = (data ?? []) as OwnPinRow[]
        rows.push(...batch)
        if (batch.length < OWN_PINS_PAGE) break
        after = batch[batch.length - 1].pin_id
      }
      const pins = rows.map((row) => ({
        id: row.pin_id,
        name: row.name,
        latitude: row.latitude,
        longitude: row.longitude,
        permitRequired: row.permit_required,
        visibility: row.visibility,
        pinType: row.pin_type,
        createdAt: row.created_at,
        isFavorite: row.is_favorite,
        originalPinId: row.original_pin_id,
        favoriteCount: row.favorite_count,
        publishedAt: row.published_at,
      }))
      // Newest first (the RPC pages by pin_id).
      pins.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
      return { pins, error: null }
    },
    async setPinVisibility(pinId, visibility) {
      const { error } = await client.rpc('set_pin_visibility', { p_pin_id: pinId, p_visibility: visibility })
      return { error: error ? toBackendError(error) : null }
    },
  }
}

const OWN_PINS_PAGE = 500
const MAX_OWN_PIN_PAGES = 20

interface OwnPinRow {
  pin_id: string
  name: string
  latitude: number
  longitude: number
  permit_required: PermitRequired
  visibility: PinVisibility
  pin_type: 'normal' | 'favorite'
  created_at: string
  is_favorite: boolean
  original_pin_id: string | null
  favorite_count: number | null
  published_at: string | null
}

/** Body of a non-2xx Edge Function answer, or null when it is not JSON. */
async function readFunctionError(error: unknown): Promise<{ status: number; body: unknown } | null> {
  if (!(error instanceof FunctionsHttpError)) return null
  const response = error.context as Response
  let body: unknown = null
  try {
    body = await response.json()
  } catch {
    body = null
  }
  return { status: response.status, body }
}

function bodyErrorCode(body: unknown): string | undefined {
  if (typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string') return body.error
  return undefined
}

const SIGNED_URL_SECONDS = 600
const STORAGE_NAME_RE = /^[0-9a-f-]{36}\.webp$/i

/** Signs known `pin-images` object paths with ONE `createSignedUrls` call (600 s). Result is keyed by path. */
export async function signStoragePaths(
  client: SupabaseClient,
  paths: string[],
): Promise<{ urls: Record<string, string> | null; error: BackendError | null }> {
  if (paths.length === 0) return { urls: {}, error: null }
  const { data, error } = await client.storage.from('pin-images').createSignedUrls(paths, SIGNED_URL_SECONDS)
  if (error) return { urls: null, error: { code: 'storage_failed', message: error.message } }
  const urls: Record<string, string> = {}
  for (const d of data ?? []) if (d.path && d.signedUrl) urls[d.path] = d.signedUrl
  return { urls, error: null }
}

/**
 * Pin images on the shared client. Uploads go through the `request-upload` and `process-upload`
 * Edge Functions; reads use Storage signed URLs. Nothing here needs a secret key.
 */
export function createSupabasePinImagesBackend(client: SupabaseClient): PinImagesBackend {
  return {
    async requestUpload(pinId, contentType, byteSize, reservedImageId) {
      const { data, error } = await client.functions.invoke('request-upload', {
        body: reservedImageId
          ? { pin_id: pinId, reserved_image_id: reservedImageId }
          : { pin_id: pinId, content_type: contentType, byte_size: byteSize },
      })
      if (error) {
        const answer = await readFunctionError(error)
        if (!answer) throw error // network or relay failure
        return { ticket: null, error: { code: bodyErrorCode(answer.body) ?? 'request_failed', message: undefined } }
      }
      const row = data as { image_id?: unknown; sort_order?: unknown; path?: unknown; token?: unknown } | null
      if (
        !row ||
        typeof row.image_id !== 'string' ||
        typeof row.sort_order !== 'number' ||
        typeof row.path !== 'string' ||
        typeof row.token !== 'string'
      ) {
        return { ticket: null, error: { code: 'request_failed' } }
      }
      return { ticket: { imageId: row.image_id, sortOrder: row.sort_order, path: row.path, token: row.token }, error: null }
    },
    async uploadRaw(ticket, file) {
      const { error } = await client.storage.from('uploads-raw').uploadToSignedUrl(ticket.path, ticket.token, file, {
        contentType: file.type || undefined,
      })
      return { error: error ? { code: 'upload_failed', message: error.message } : null }
    },
    async processUpload(imageId) {
      const { data, error } = await client.functions.invoke('process-upload', { body: { image_id: imageId } })
      if (error) {
        const answer = await readFunctionError(error)
        if (!answer) throw error
        return answer
      }
      return { status: 200, body: data }
    },
    async listPinImages(pinId) {
      const { data, error } = await client
        .from('pin_images')
        .select('image_id, sort_order, slot_state')
        .eq('pin_id', pinId)
        .order('sort_order', { ascending: true })
      if (error) return { slots: null, error: toBackendError(error) }
      const rows = (data ?? []) as Array<{ image_id: string; sort_order: number; slot_state: 'reserved' | 'active' }>
      return {
        slots: rows.map((r) => ({ imageId: r.image_id, sortOrder: r.sort_order, state: r.slot_state })),
        error: null,
      }
    },
    async getImageUrls(imageIds) {
      if (imageIds.length === 0) return { urls: {}, error: null }
      // `images.storage_path` has no API grant. The object is `{image_id}/{token}.webp`; the Storage
      // select policy (private.can_read_image) lets the caller list the folder of an image it may read.
      const names = await Promise.all(
        imageIds.map(async (id) => {
          const { data, error } = await client.storage.from('pin-images').list(id, { limit: 5 })
          if (error) return { id, path: null, failed: true }
          const file = (data ?? []).find((f) => STORAGE_NAME_RE.test(f.name))
          return { id, path: file ? `${id}/${file.name}` : null, failed: false }
        }),
      )
      if (names.some((n) => n.failed)) return { urls: null, error: { code: 'storage_failed' } }
      const found = names.filter((n): n is { id: string; path: string; failed: boolean } => n.path !== null)
      if (found.length === 0) return { urls: {}, error: null }
      const signed = await signStoragePaths(client, found.map((n) => n.path))
      if (!signed.urls) return { urls: null, error: signed.error }
      const urls: Record<string, string> = {}
      for (const n of found) {
        const url = signed.urls[n.path]
        if (url) urls[n.id] = url
      }
      return { urls, error: null }
    },
  }
}

interface SpeciesRow {
  species_id: number
  slug: string
  scientific_name: string
  name_en: string
  name_sv: string
  /** Only returned by `search_species`. */
  matched_lang?: string | null
  matched_name?: string | null
}

const SPECIES_COLUMNS = 'species_id, slug, scientific_name, name_en, name_sv'

function toSpecies(row: SpeciesRow): Species {
  return {
    id: row.species_id,
    slug: row.slug,
    scientificName: row.scientific_name,
    nameEn: row.name_en,
    nameSv: row.name_sv,
  }
}

/** A `search_species` row: the species plus the matched language and name when the server sent them. */
function toSearchResult(row: SpeciesRow): Species {
  const species = toSpecies(row)
  if (row.matched_lang) {
    species.matchedLang = row.matched_lang
    species.matchedName = row.matched_name ?? null
  }
  return species
}

/**
 * Species on the shared client. Reads go through row-level security: anon and signed-in users see
 * approved species only, and `pin_species` rows only for pins they can see.
 */
export function createSupabaseSpeciesBackend(client: SupabaseClient): SpeciesBackend {
  return {
    catalogue: createCatalogueReader(client),
    async listSpecies() {
      const { data, error } = await client
        .from('species')
        .select(SPECIES_COLUMNS)
        .eq('status', 'approved')
        .order('name_en', { ascending: true })
      if (error) return { species: null, error: toBackendError(error) }
      return { species: ((data ?? []) as SpeciesRow[]).map(toSpecies), error: null }
    },
    async getSpecies(id) {
      const { data, error } = await client
        .from('species')
        .select(SPECIES_COLUMNS)
        .eq('species_id', id)
        .eq('status', 'approved')
        .maybeSingle()
      if (error) return { species: null, error: toBackendError(error) }
      return { species: data ? toSpecies(data as SpeciesRow) : null, error: null }
    },
    async searchSpecies(query) {
      const { data, error } = await client.rpc('search_species', { p_query: query })
      if (error) return { species: null, error: toBackendError(error) }
      return { species: ((data ?? []) as SpeciesRow[]).map(toSearchResult), error: null }
    },
    async listPinSpecies(pinId) {
      const { data, error } = await client
        .from('pin_species')
        .select(`sort_order, species:species (${SPECIES_COLUMNS})`)
        .eq('pin_id', pinId)
        .order('sort_order', { ascending: true })
      if (error) return { species: null, error: toBackendError(error) }
      const rows = (data ?? []) as unknown as Array<{ species: SpeciesRow | null }>
      return {
        species: rows.flatMap((row) => (row.species ? [toSpecies(row.species)] : [])),
        error: null,
      }
    },
  }
}

/**
 * Own pin design on the shared client. Both calls rely on row-level security: the select policy
 * returns only the caller's row, and the update grant covers `design_data` only.
 */
export function createSupabasePinDesignBackend(client: SupabaseClient): PinDesignBackend {
  return {
    async getOwnDesign() {
      const { data, error } = await client.from('user_pin_designs').select('design_data').maybeSingle()
      if (error) return { design: null, error: toBackendError(error) }
      return { design: data ? (data as { design_data: unknown }).design_data : null, error: null }
    },
    async saveOwnDesign(design) {
      const { data: sessionData } = await client.auth.getSession()
      const userId = sessionData.session?.user.id
      if (!userId) return { error: { code: 'not_signed_in', message: 'Not signed in.' } }
      const { data, error } = await client
        .from('user_pin_designs')
        .update({ design_data: design })
        .eq('user_id', userId)
        .select('user_id')
      if (error) return { error: toBackendError(error) }
      if (!data || data.length === 0) return { error: { code: 'not_found', message: 'No design row.' } }
      return { error: null }
    },
  }
}

/**
 * Pin popup reads on the shared client. `pins` columns are granted to API roles (description and
 * permit_info included), `pin_private_notes` has owner-only RLS, `get_pin_owner_info` and
 * `delete_own_pin(uuid)` are existing RPCs.
 */
export function createSupabasePinPopupBackend(client: SupabaseClient): PinPopupBackend {
  return {
    async getPinDetails(pinId) {
      const { data, error } = await client
        .from('pins')
        .select('pin_id, name, description, permit_required, permit_info, visibility, pin_type, latitude, longitude, updated_at')
        .eq('pin_id', pinId)
        .maybeSingle()
      if (error) return { pin: null, error: toBackendError(error) }
      if (!data) return { pin: null, error: null }
      const row = data as {
        updated_at: string
        pin_id: string
        name: string
        description: string | null
        permit_required: PermitRequired
        permit_info: string | null
        visibility: PinVisibility
        pin_type: 'normal' | 'favorite'
        latitude: number
        longitude: number
      }
      return {
        pin: {
          updatedAt: row.updated_at,
          latitude: row.latitude,
          longitude: row.longitude,
          id: row.pin_id,
          name: row.name,
          description: row.description,
          permitRequired: row.permit_required,
          permitInfo: row.permit_info,
          visibility: row.visibility,
          pinType: row.pin_type,
        },
        error: null,
      }
    },
    async getPinOwnerInfo(pinId) {
      const { data, error } = await client.rpc('get_pin_owner_info', { p_pin_ids: [pinId] })
      if (error) return { info: null, error: toBackendError(error) }
      const row = ((data ?? []) as Array<{
        pin_id: string
        owner_username: string | null
        design_data: unknown
        is_own: boolean
        owner_id: string | null
        favorite_count: number | null
        published_at: string | null
      }>).find((r) => r.pin_id === pinId)
      if (!row) return { info: null, error: null }
      return {
        info: {
          ownerUsername: row.owner_username,
          design: row.design_data,
          isOwn: row.is_own,
          ownerId: row.owner_id,
          favoriteCount: row.favorite_count,
          publishedAt: row.published_at,
        },
        error: null,
      }
    },
    async getPrivateNote(pinId) {
      const { data, error } = await client.from('pin_private_notes').select('note').eq('pin_id', pinId).maybeSingle()
      if (error) return { note: null, error: toBackendError(error) }
      return { note: data ? (data as { note: string }).note : null, error: null }
    },
    async deletePin(pinId) {
      const { error } = await client.rpc('delete_own_pin', { p_pin_id: pinId })
      return { error: error ? toBackendError(error) : null }
    },
    async savePinEdit(pinId, edit) {
      const { data, error } = await client.rpc('save_pin_edit', {
        p_pin_id: pinId, p_edit_id: edit.editId, p_expected_updated_at: edit.expectedUpdatedAt,
        p_visibility: edit.visibility, p_changes: edit.changes, p_remove_images: edit.removeImages,
        p_release_slots: edit.releaseSlots, p_photo_sizes: edit.photoSizes,
      })
      if (error) return { imageIds: null, error: toBackendError(error) }
      if (!Array.isArray(data) || data.length !== edit.photoSizes.length || !data.every(id => typeof id === 'string')) {
        return { imageIds: null, error: { code: 'unconfirmed_edit' } }
      }
      return { imageIds: data as string[], error: null }
    },
    async listEditPhotos(pinId) {
      const { data, error } = await client.rpc('list_pin_edit_photos', { p_pin_id: pinId })
      if (error) return { slots: null, error: toBackendError(error) }
      const slots: EditPhotoSlot[] = []
      if (!Array.isArray(data)) return { slots: null, error: { code: 'invalid_photo_slots' } }
      for (const row of data) {
        if (row.slot_state === 'unavailable') {
          slots.push({ sortOrder: row.sort_order, state: 'unavailable', imageId: null })
        } else if ((row.slot_state === 'active' || row.slot_state === 'reserved') && typeof row.image_id === 'string') {
          slots.push({ sortOrder: row.sort_order, state: row.slot_state, imageId: row.image_id })
        } else {
          return { slots: null, error: { code: 'invalid_photo_slots' } }
        }
      }
      return { slots, error: null }
    },
  }
}

interface ImageRow {
  image_id: string
  pin_id: string
  pin_name: string
  pin_type?: 'normal' | 'favorite'
  sort_order: number
  storage_path: string
}

/** Maps image rows and signs all their paths with ONE batch call (no per-image storage.list). */
async function toProfileImages(
  client: SupabaseClient,
  rows: ImageRow[],
): Promise<{ images: ProfileImage[] | null; error: BackendError | null }> {
  const signed = await signStoragePaths(client, rows.map((r) => r.storage_path))
  if (!signed.urls) return { images: null, error: signed.error }
  const urls = signed.urls
  return {
    images: rows.map((r) => ({
      imageId: r.image_id,
      pinId: r.pin_id,
      pinName: r.pin_name,
      ...(r.pin_type ? { pinType: r.pin_type } : {}),
      sortOrder: r.sort_order,
      storagePath: r.storage_path,
      url: urls[r.storage_path] ?? null,
    })),
    error: null,
  }
}

/** Profile reads on the shared client. All RPCs are keyed by user id and need no secret key. */
export function createSupabaseProfileBackend(client: SupabaseClient): ProfileBackend {
  return {
    async getPublicProfileByUsername(username) {
      const { data, error } = await client.rpc('get_public_profile', { p_username: username })
      if (error) return { profile: null, error: toBackendError(error) }
      const row = ((data ?? []) as Array<{ username: string; design_data: unknown; user_id: string }>)[0]
      if (!row) return { profile: null, error: null }
      return { profile: { userId: row.user_id, username: row.username, design: row.design_data }, error: null }
    },
    async getPublicProfileById(userId) {
      const { data, error } = await client.rpc('get_public_profile_by_id', { p_user_id: userId })
      if (error) return { profile: null, error: toBackendError(error) }
      const row = ((data ?? []) as Array<{ username: string; design_data: unknown; user_id: string }>)[0]
      if (!row) return { profile: null, error: null }
      return { profile: { userId: row.user_id, username: row.username, design: row.design_data }, error: null }
    },
    async getProfileFavoriteTotal(userId) {
      const { data, error } = await client.rpc('get_profile_favorite_total', { p_user_id: userId })
      if (error) return { total: null, error: toBackendError(error) }
      const row = ((data ?? []) as Array<{ favorite_total: number }>)[0]
      return { total: row ? row.favorite_total : 0, error: null }
    },
    async listProfilePins(userId, sort, page) {
      const { data, error } = await client.rpc('list_profile_pins', {
        p_user_id: userId,
        p_sort: sort,
        p_limit: page.limit,
        p_after_published_at: page.afterPublishedAt ?? null,
        p_after_pin_id: page.afterPinId ?? null,
      })
      if (error) return { pins: null, error: toBackendError(error) }
      const rows = (data ?? []) as Array<{
        pin_id: string
        name: string
        latitude: number
        longitude: number
        created_at: string
        published_at: string
        popularity: number
      }>
      return {
        pins: rows.map((r) => ({
          id: r.pin_id,
          name: r.name,
          latitude: r.latitude,
          longitude: r.longitude,
          createdAt: r.created_at,
          publishedAt: r.published_at,
          popularity: r.popularity,
        })),
        error: null,
      }
    },
    async listProfileImages(userId, page) {
      const { data, error } = await client.rpc('list_profile_images', {
        p_user_id: userId,
        p_after_pin_id: page.afterPinId ?? null,
        p_after_sort_order: page.afterSortOrder ?? null,
        p_limit: page.limit,
      })
      if (error) return { images: null, error: toBackendError(error) }
      return toProfileImages(client, (data ?? []) as ImageRow[])
    },
    async listOwnImages(page) {
      const { data, error } = await client.rpc('list_own_images', {
        p_after_pin_id: page.afterPinId ?? null,
        p_after_sort_order: page.afterSortOrder ?? null,
        p_limit: page.limit,
      })
      if (error) return { images: null, error: toBackendError(error) }
      return toProfileImages(client, (data ?? []) as ImageRow[])
    },
  }
}

// One shared client, so auth and pins use the same session (a second client would
// share the storage key and log a "multiple GoTrueClient" warning).
let defaultClient: SupabaseClient | null | undefined

function getDefaultClient(): SupabaseClient | null {
  if (defaultClient === undefined) {
    const url = import.meta.env.VITE_SUPABASE_URL
    const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
    defaultClient = url && key ? createSupabaseClient(url, key) : null
  }
  return defaultClient
}

export function createDefaultBackend(): AuthBackend | null {
  const client = getDefaultClient()
  return client ? createSupabaseBackend(client) : null
}

export function createDefaultMapZonesBackend() {
  const client = getDefaultClient()
  return client ? createMapZonesBackend(client) : null
}

export function createDefaultFavouritesBackend() {
  const client = getDefaultClient()
  return client ? createFavouritesBackend(client) : null
}

export function createDefaultPinsBackend(): PinsBackend | null {
  const client = getDefaultClient()
  return client ? createSupabasePinsBackend(client) : null
}

export function createDefaultPinSettingsBackend(): PinSettingsBackend | null {
  const client = getDefaultClient()
  return client ? createSupabasePinSettingsBackend(client) : null
}

export function createDefaultSpeciesBackend(): SpeciesBackend | null {
  const client = getDefaultClient()
  return client ? createSupabaseSpeciesBackend(client) : null
}

export function createDefaultPinImagesBackend(): PinImagesBackend | null {
  const client = getDefaultClient()
  return client ? createSupabasePinImagesBackend(client) : null
}

export function createDefaultPinPopupBackend(): PinPopupBackend | null {
  const client = getDefaultClient()
  return client ? createSupabasePinPopupBackend(client) : null
}

export function createDefaultPinDesignBackend(): PinDesignBackend | null {
  const client = getDefaultClient()
  return client ? createSupabasePinDesignBackend(client) : null
}

export function createDefaultProfileBackend(): ProfileBackend | null {
  const client = getDefaultClient()
  return client ? createSupabaseProfileBackend(client) : null
}

export function createDefaultModerationApi() {
  const client = getDefaultClient()
  return client ? createModerationApi(client) : null
}
