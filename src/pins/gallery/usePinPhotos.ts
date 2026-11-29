import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import type { PinImagesBackend } from '../../supabase/backend'
import { prepareImage } from './prepareImage'
import { uploadPhoto } from './uploadPhoto'

export const MAX_PHOTOS = 7
export const PHOTO_LIMIT_MESSAGE = 'You can add up to 7 photos.'

export type PhotoStatus = 'ready' | 'waiting' | 'uploading' | 'processing' | 'done' | 'failed'

interface PhotoItem {
  key: number
  blob: Blob
  previewUrl: string
  status: PhotoStatus
  message?: string
  /** Preassigned in the same transaction as an existing pin's edit. */
  reservedImageId?: string
  retryable?: boolean
  /** The raw bytes are already uploaded; retry processing only. */
  resumeImageId?: string
}

export function usePinPhotos(imagesBackend: PinImagesBackend | null, occupied = 0) {
  const mounted = useRef(true)
  const locked = useRef(false)
  const [photos, setPhotos] = useState<PhotoItem[]>([])
  const photosRef = useRef<PhotoItem[]>([])
  const [preparing, setPreparing] = useState(0)
  const pendingRef = useRef(0)
  const prepareChain = useRef<Promise<void>>(Promise.resolve())
  const nextKey = useRef(1)
  const [photoProblems, setPhotoProblems] = useState<string[]>([])
  const [uploading, setUploading] = useState(false)
  const uploadingRef = useRef(false)
  const updatePhotos = useCallback((change: (current: PhotoItem[]) => PhotoItem[]) => {
    photosRef.current = change(photosRef.current)
    if (mounted.current) setPhotos(photosRef.current)
  }, [])

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      for (const photo of photosRef.current) URL.revokeObjectURL(photo.previewUrl)
    }
  }, [])

  const photoCount = occupied + photos.length + preparing
  const photosFull = photoCount >= MAX_PHOTOS

  function onPickPhotos(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (files.length === 0 || locked.current) return
    setPhotoProblems([])
    const room = Math.max(0, MAX_PHOTOS - occupied - photosRef.current.length - pendingRef.current)
    const accepted = files.slice(0, room)
    if (accepted.length < files.length) {
      setPhotoProblems(['Some selected photos did not fit in the remaining slots.'])
    }
    if (accepted.length === 0) return
    pendingRef.current += accepted.length
    setPreparing(pendingRef.current)
    // Prepared one after the other, in selection order, even across several selections.
    prepareChain.current = prepareChain.current.then(async () => {
      for (const file of accepted) {
        try {
          const prepared = await prepareImage(file)
          if (mounted.current) {
            updatePhotos((current) => [
              ...current,
              {
                key: nextKey.current++,
                blob: prepared.blob,
                previewUrl: URL.createObjectURL(prepared.blob),
                status: 'ready',
              },
            ])
          }
        } catch (problem) {
          const message = problem instanceof Error ? problem.message : "This photo couldn't be read."
          if (mounted.current) setPhotoProblems((current) => [...current, `${file.name || 'Photo'}: ${message}`])
        }
        pendingRef.current -= 1
        if (mounted.current) setPreparing(pendingRef.current)
      }
    })
  }

  function removePhoto(key: number) {
    if (locked.current) return
    const target = photosRef.current.find((p) => p.key === key)
    if (!target) return
    URL.revokeObjectURL(target.previewUrl)
    updatePhotos((current) => current.filter((p) => p.key !== key))
  }

  /** Uploads every waiting or failed photo, one at a time, in list order. Done photos are never touched. */
  async function runUploads(pinId: string) {
    if (!pinId || !imagesBackend || uploadingRef.current) return
    const keys = photosRef.current.filter((p) => p.status === 'waiting' || (p.status === 'failed' && p.retryable !== false)).map((p) => p.key)
    if (keys.length === 0) return
    uploadingRef.current = true
    if (mounted.current) setUploading(true)
    updatePhotos((current) =>
      current.map((p) => (keys.includes(p.key) ? { ...p, status: 'waiting', message: undefined } : p)),
    )
    for (const key of keys) {
      const item = photosRef.current.find((p) => p.key === key)
      if (!item || item.status === 'done') continue
      const outcome = await uploadPhoto(imagesBackend, pinId, item.blob, {
        resumeImageId: item.resumeImageId,
        reservedImageId: item.reservedImageId,
        onStage: (stage) => updatePhotos((current) => current.map((p) => (p.key === key ? { ...p, status: stage } : p))),
      })
      updatePhotos((current) =>
        current.map((p) =>
          p.key !== key
            ? p
            : outcome.ok
              ? { ...p, status: 'done', message: undefined, resumeImageId: undefined }
              : { ...p, status: 'failed', message: outcome.message, resumeImageId: outcome.resumeImageId, retryable: outcome.retryable },
        ),
      )
    }
    uploadingRef.current = false
    if (mounted.current) setUploading(false)
  }

  async function startUploads(pinId: string, reservedIds?: string[]) {
    locked.current = true
    updatePhotos((current) => current.map((p, index) => ({
      ...p, status: pinId ? 'waiting' : 'failed', reservedImageId: reservedIds?.[index],
      message: pinId ? undefined : "The photo couldn't be uploaded. Please try again.",
    })))
    await runUploads(pinId)
  }

  return { photos, preparing, photosFull, photoProblems, onPickPhotos, removePhoto, startUploads, runUploads, uploading, uploadingRef }
}

export type PhotoQueue = ReturnType<typeof usePinPhotos>
