import { processUploadWithRetry } from '../../features/images/processUploadWithRetry'
import type { PinImagesBackend } from '../../supabase/backend'

export type PhotoStage = 'uploading' | 'processing'

export type PhotoOutcome =
  | { ok: true; imageId: string }
  /**
   * `resumeImageId` is set when the raw file is already uploaded and only processing failed
   * transiently: a retry re-runs process-upload for the same image instead of reserving another slot.
   */
  | { ok: false; message: string; resumeImageId?: string; retryable?: boolean }

export const UPLOAD_LIMIT_MESSAGE = 'This fishing spot already has 7 photos.'
export const UPLOAD_NETWORK_MESSAGE = "The photo couldn't be uploaded. Check your connection and try again."
export const UPLOAD_GENERIC_MESSAGE = "The photo couldn't be uploaded. Please try again."
export const UPLOAD_SESSION_MESSAGE = 'Please sign in again and try once more.'
export const UPLOAD_NOT_OWNER_MESSAGE = 'You can only add photos to your own pins.'

/** Failures after which the uploaded raw file is still usable, so a retry may skip request-upload. */
const RESUMABLE_CODES = new Set(['processing_failed_transient', 'processing_in_progress'])

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

function describeRequestError(code: string | undefined): string {
  switch (code) {
    case 'upload_unavailable':
      return 'This upload slot is no longer available. Reopen the editor to check the gallery.'
    case 'image_limit_reached':
      return UPLOAD_LIMIT_MESSAGE
    case 'not_authenticated':
      return UPLOAD_SESSION_MESSAGE
    case 'not_owner':
      return UPLOAD_NOT_OWNER_MESSAGE
    default:
      return UPLOAD_GENERIC_MESSAGE
  }
}

/**
 * One photo: request-upload, signed upload of the (already downscaled) file, process-upload with
 * the single automatic retry. Never rejects.
 */
export async function uploadPhoto(
  backend: PinImagesBackend,
  pinId: string,
  file: Blob,
  options: {
    resumeImageId?: string
    reservedImageId?: string
    onStage?: (stage: PhotoStage) => void
    sleep?: (ms: number) => Promise<void>
  } = {},
): Promise<PhotoOutcome> {
  const { onStage, sleep = realSleep } = options
  let imageId = options.resumeImageId

  if (!imageId) {
    onStage?.('uploading')
    const reserved = options.reservedImageId
    try {
      const requested = reserved
        ? await backend.requestUpload(pinId, file.type || 'image/jpeg', file.size, reserved)
        : await backend.requestUpload(pinId, file.type || 'image/jpeg', file.size)
      if (requested.error || !requested.ticket) {
        return { ok: false, message: describeRequestError(requested.error?.code),
          retryable: !reserved || !['upload_unavailable', 'not_owner'].includes(requested.error?.code ?? '') }
      }
      if (reserved && requested.ticket.imageId !== reserved) return { ok: false, message: UPLOAD_GENERIC_MESSAGE }
      imageId = requested.ticket.imageId
      const uploaded = await backend.uploadRaw(requested.ticket, file)
      if (uploaded.error && !reserved) return { ok: false, message: UPLOAD_NETWORK_MESSAGE }
      // For a reserved edit slot the upload response may be lost, or the raw file may
      // already exist. Processing the same ID resolves both cases without overwriting it.
    } catch {
      if (!reserved || !imageId) return { ok: false, message: UPLOAD_NETWORK_MESSAGE }
    }
  }

  onStage?.('processing')
  const id = imageId
  const result = await processUploadWithRetry(id, { invoke: (imageIdToProcess) => backend.processUpload(imageIdToProcess), sleep })
  if (result.ok) return { ok: true, imageId: id }
  return {
    ok: false,
    message: result.userMessage,
    retryable: !options.reservedImageId || RESUMABLE_CODES.has(result.code) ||
      result.code === 'upload_missing' || result.code === 'not_authenticated',
    ...(RESUMABLE_CODES.has(result.code) ? { resumeImageId: id } : {}),
  }
}
