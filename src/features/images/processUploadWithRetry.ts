// Client retry policy for the process-upload Edge Function (D-40, Requirement 17.23 to 17.28).
// Pure and framework-free: the caller supplies the network call and the timer.
//
// Rules:
// - At most ONE automatic retry, so at most two invocations.
// - Retry only transient outcomes: a thrown error (network), status 546 (WORKER_LIMIT), any 5xx
//   (including 503 processing_failed_transient).
// - 409 processing_in_progress: wait retry_after_seconds (at most 180 s), then retry. This counts
//   as the single retry.
// - Every other 4xx is permanent and is never retried (image_too_large, image_invalid,
//   not_owner, image_removed, ...).
// - A 200 {status:'active'} is success, including after a retry whose first call actually finished.

export interface InvokeResponse {
  status: number
  body: unknown
}

export interface ProcessUploadDeps {
  /** Calls process-upload for the image. May throw on network errors. */
  invoke(imageId: string): Promise<InvokeResponse>
  sleep(ms: number): Promise<void>
}

export type ProcessUploadResult = { ok: true } | { ok: false; code: string; userMessage: string }

export const MAX_WAIT_SECONDS = 180
const DEFAULT_WAIT_SECONDS = 180

const MESSAGES: Record<string, string> = {
  image_too_large: 'This photo is too large to process. Please choose a smaller photo.',
  image_invalid: 'This file is not a valid image, or it is damaged. Please choose another photo.',
  not_owner: 'You can only add photos to your own pins.',
  image_removed: 'This photo was removed before it could be saved. Please start a new upload.',
  not_authenticated: 'Please sign in again and try once more.',
  upload_missing: 'The upload did not finish. Please try again.',
  processing_in_progress: 'The photo is still being processed. Please try again in a moment.',
}
const GENERIC_MESSAGE = 'The photo could not be processed. Please try again.'

type Outcome =
  | { kind: 'success' }
  | { kind: 'transient'; code: string }
  | { kind: 'in_progress'; waitSeconds: number }
  | { kind: 'permanent'; code: string }

function errorCode(body: unknown): string | null {
  if (typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string') return body.error
  return null
}

function classify(res: InvokeResponse): Outcome {
  const { status, body } = res
  const code = errorCode(body)
  if (status === 200) {
    const ok = typeof body === 'object' && body !== null && 'status' in body && body.status === 'active'
    return ok ? { kind: 'success' } : { kind: 'transient', code: 'processing_failed_transient' }
  }
  if (status === 409 && code === 'processing_in_progress') {
    const raw = typeof body === 'object' && body !== null && 'retry_after_seconds' in body ? Number(body.retry_after_seconds) : NaN
    const seconds = Number.isFinite(raw) ? Math.min(MAX_WAIT_SECONDS, Math.max(0, raw)) : DEFAULT_WAIT_SECONDS
    return { kind: 'in_progress', waitSeconds: seconds }
  }
  if (status === 546 || status >= 500) return { kind: 'transient', code: 'processing_failed_transient' }
  if (status >= 400) return { kind: 'permanent', code: code ?? 'processing_failed' }
  return { kind: 'transient', code: 'processing_failed_transient' } // 1xx/3xx: not an answer from the function
}

async function attempt(imageId: string, deps: ProcessUploadDeps): Promise<Outcome> {
  try {
    return classify(await deps.invoke(imageId))
  } catch {
    return { kind: 'transient', code: 'processing_failed_transient' }
  }
}

function failure(code: string): ProcessUploadResult {
  return { ok: false, code, userMessage: MESSAGES[code] ?? GENERIC_MESSAGE }
}

export async function processUploadWithRetry(imageId: string, deps: ProcessUploadDeps): Promise<ProcessUploadResult> {
  const first = await attempt(imageId, deps)
  if (first.kind === 'success') return { ok: true }
  if (first.kind === 'permanent') return failure(first.code)
  if (first.kind === 'in_progress') await deps.sleep(first.waitSeconds * 1000)

  const second = await attempt(imageId, deps)
  if (second.kind === 'success') return { ok: true }
  if (second.kind === 'in_progress') return failure('processing_in_progress')
  return failure(second.code)
}
