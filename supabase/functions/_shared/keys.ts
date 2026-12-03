// Reads the project's API keys for Edge Functions (Supabase API key model, sb_publishable_ /
// sb_secret_). Shared by request-upload, process-upload and storage-worker.
//
// Supabase provisions SUPABASE_SECRET_KEYS and SUPABASE_PUBLISHABLE_KEYS as JSON objects such as
// {"default":"sb_secret_..."} on the platform and in the local CLI. The singular names
// SUPABASE_SECRET_KEY / SUPABASE_PUBLISHABLE_KEY are the self-hosted fallback. The plural name
// wins. Malformed or empty JSON counts as "not set". Keys are never logged or returned.

function fromJson(name: string): string | undefined {
  const raw = Deno.env.get(name)
  if (!raw) return undefined
  try {
    const parsed: unknown = JSON.parse(raw)
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
    const value = (parsed as Record<string, unknown>).default
    return typeof value === 'string' && value !== '' ? value : undefined
  } catch {
    return undefined
  }
}

function fromEnv(name: string): string | undefined {
  const value = Deno.env.get(name)
  return value ? value : undefined
}

// The default secret key (sb_secret_...). Never use it as proof of identity for a user.
export function secretKey(): string | undefined {
  return fromJson('SUPABASE_SECRET_KEYS') ?? fromEnv('SUPABASE_SECRET_KEY')
}

// The default publishable key (sb_publishable_...).
export function publishableKey(): string | undefined {
  return fromJson('SUPABASE_PUBLISHABLE_KEYS') ?? fromEnv('SUPABASE_PUBLISHABLE_KEY')
}

// TRANSITION ONLY (remove once the legacy anon/service_role keys are disabled and the new
// variables are confirmed in the cloud project): request-upload and process-upload fall back to
// the legacy JWT keys when the new variables are absent. storage-worker never uses these.
export function privilegedKeyWithLegacyFallback(): string | undefined {
  return secretKey() ?? fromEnv('SUPABASE_SERVICE_ROLE_KEY')
}

export function publicKeyWithLegacyFallback(): string | undefined {
  return publishableKey() ?? fromEnv('SUPABASE_ANON_KEY')
}
