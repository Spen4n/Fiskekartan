import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js'
import type {
  AuthBackend,
  AuthUser,
  BackendError,
  PermitRequired,
  PinDesignBackend,
  PinVisibility,
  PinsBackend,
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
        p_visibility: input.visibility,
        p_species: input.species ?? [],
      })
      if (error) return { pinId: null, error: toBackendError(error) }
      return { pinId: typeof data === 'string' ? data : null, error: null }
    },
    async listOwnPins() {
      // `pins.owner_id` is not granted to API roles, so "own" cannot be filtered by column.
      // Row-level security shows a private pin to its owner only, so `visibility = 'private'`
      // returns exactly the caller's own private pins and private favourite copies.
      // Own PUBLIC pins are not returned yet (no public pins can be created in this version);
      // that needs a server-side `list_own_pins` function (see the H2 report).
      const { data, error } = await client
        .from('pins')
        .select('pin_id, name, latitude, longitude, permit_required, visibility, pin_type, created_at')
        .eq('visibility', 'private')
        .order('created_at', { ascending: false })
      if (error) return { pins: null, error: toBackendError(error) }
      const rows = (data ?? []) as Array<{
        pin_id: string
        name: string
        latitude: number
        longitude: number
        permit_required: PermitRequired
        visibility: PinVisibility
        pin_type: 'normal' | 'favorite'
        created_at: string
      }>
      return {
        pins: rows.map((row) => ({
          id: row.pin_id,
          name: row.name,
          latitude: row.latitude,
          longitude: row.longitude,
          permitRequired: row.permit_required,
          visibility: row.visibility,
          pinType: row.pin_type,
          createdAt: row.created_at,
        })),
        error: null,
      }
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

export function createDefaultPinsBackend(): PinsBackend | null {
  const client = getDefaultClient()
  return client ? createSupabasePinsBackend(client) : null
}

export function createDefaultSpeciesBackend(): SpeciesBackend | null {
  const client = getDefaultClient()
  return client ? createSupabaseSpeciesBackend(client) : null
}

export function createDefaultPinDesignBackend(): PinDesignBackend | null {
  const client = getDefaultClient()
  return client ? createSupabasePinDesignBackend(client) : null
}
