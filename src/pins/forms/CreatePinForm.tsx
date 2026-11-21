import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { useAuth } from '../../auth'
import { describePinError, SESSION_MESSAGE, type PermitRequired, type PinVisibility } from '../api'
import { useSpeciesBackend } from '../../species/SpeciesContext'
import { usePinImagesBackend } from '../gallery/PinImagesContext'
import { prepareImage } from '../gallery/prepareImage'
import { uploadPhoto } from '../gallery/uploadPhoto'
import { useOwnPins } from '../OwnPinsContext'
import SpeciesPicker from '../species/SpeciesPicker'
import { PUBLICATION_NOTICE } from './publicationNotice'
import { formatPosition, validatePinForm } from './validation'
import '../pins.css'

export interface CreatePinFormProps {
  latitude: number
  longitude: number
  /** Initial value of the visibility choice. Defaults to private. */
  visibility?: PinVisibility
  onClose: () => void
}

export const MAX_PHOTOS = 7
export const PHOTO_LIMIT_MESSAGE = 'You can add up to 7 photos.'
export const CLOSE_WHILE_UPLOADING_MESSAGE = 'Uploads are still running. Close anyway?'

const PERMIT_OPTIONS: ReadonlyArray<{ value: PermitRequired; label: string }> = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
  { value: 'unknown', label: "Don't know" },
]

type PhotoStatus = 'ready' | 'waiting' | 'uploading' | 'processing' | 'done' | 'failed'

interface PhotoItem {
  key: number
  blob: Blob
  previewUrl: string
  status: PhotoStatus
  message?: string
  /** Set when only processing failed transiently: the retry re-runs process-upload for this image. */
  resumeImageId?: string
}

const STATUS_TEXT: Record<Exclude<PhotoStatus, 'failed' | 'ready'>, string> = {
  waiting: 'Waiting',
  uploading: 'Uploading…',
  processing: 'Processing…',
  done: 'Done',
}

function plural(n: number): string {
  return n === 1 ? '1 photo' : `${n} photos`
}

export default function CreatePinForm({
  latitude,
  longitude,
  visibility: initialVisibility = 'private',
  onClose,
}: CreatePinFormProps) {
  const auth = useAuth()
  const { backend, reload } = useOwnPins()
  const speciesBackend = useSpeciesBackend()
  const imagesBackend = usePinImagesBackend()
  const [speciesIds, setSpeciesIds] = useState<number[]>([])
  const panelRef = useRef<HTMLDivElement>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const [name, setName] = useState('')
  const [permit, setPermit] = useState<PermitRequired | null>(null)
  const [visibility, setVisibility] = useState<PinVisibility>(initialVisibility)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const mounted = useRef(true)
  const savingRef = useRef(false)

  // Photos. The ref is the source of truth (the upload loop keeps running after the form unmounts).
  const [photos, setPhotos] = useState<PhotoItem[]>([])
  const photosRef = useRef<PhotoItem[]>([])
  const [preparing, setPreparing] = useState(0)
  const pendingRef = useRef(0)
  const prepareChain = useRef<Promise<void>>(Promise.resolve())
  const nextKey = useRef(1)
  const [photoProblems, setPhotoProblems] = useState<string[]>([])
  const [uploading, setUploading] = useState(false)
  const uploadingRef = useRef(false)
  const pinIdRef = useRef<string | null>(null)
  // Same value as pinIdRef, for rendering: the pin id once create_pin succeeded with photos ('' if unknown).
  const [createdPinId, setCreatedPinId] = useState<string | null>(null)
  const [confirmClose, setConfirmClose] = useState(false)

  const updatePhotos = useCallback((change: (current: PhotoItem[]) => PhotoItem[]) => {
    photosRef.current = change(photosRef.current)
    if (mounted.current) setPhotos(photosRef.current)
  }, [])

  const requestClose = useCallback(() => {
    if (uploadingRef.current) setConfirmClose(true)
    else onClose()
  }, [onClose])

  useEffect(() => {
    mounted.current = true
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    nameRef.current?.focus()
    return () => {
      mounted.current = false
      opener?.focus()
      for (const photo of photosRef.current) URL.revokeObjectURL(photo.previewUrl)
    }
  }, [])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !savingRef.current) requestClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [requestClose])

  const photoCount = photos.length + preparing
  const photosFull = photoCount >= MAX_PHOTOS

  function onPickPhotos(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (files.length === 0 || pinIdRef.current) return
    setPhotoProblems([])
    const room = Math.max(0, MAX_PHOTOS - photosRef.current.length - pendingRef.current)
    const accepted = files.slice(0, room)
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
    if (pinIdRef.current) return
    const target = photosRef.current.find((p) => p.key === key)
    if (!target) return
    URL.revokeObjectURL(target.previewUrl)
    updatePhotos((current) => current.filter((p) => p.key !== key))
  }

  /** Uploads every waiting or failed photo, one at a time, in list order. Done photos are never touched. */
  async function runUploads() {
    const pinId = pinIdRef.current
    if (!pinId || !imagesBackend || uploadingRef.current) return
    const keys = photosRef.current.filter((p) => p.status === 'waiting' || p.status === 'failed').map((p) => p.key)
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
        onStage: (stage) => updatePhotos((current) => current.map((p) => (p.key === key ? { ...p, status: stage } : p))),
      })
      updatePhotos((current) =>
        current.map((p) =>
          p.key !== key
            ? p
            : outcome.ok
              ? { ...p, status: 'done', message: undefined, resumeImageId: undefined }
              : { ...p, status: 'failed', message: outcome.message, resumeImageId: outcome.resumeImageId },
        ),
      )
    }
    uploadingRef.current = false
    if (mounted.current) setUploading(false)
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    if (savingRef.current || saved || pinIdRef.current || preparing > 0) return
    setError(null)
    const problem = validatePinForm({ name, permitRequired: permit })
    if (problem || permit === null) {
      setError(problem)
      return
    }
    if (auth.status !== 'signed-in' || !backend) {
      setError(SESSION_MESSAGE)
      return
    }
    savingRef.current = true
    setSaving(true)
    let failure: string | null = null
    let pinId: string | null = null
    try {
      const result = await backend.createPin({
        name: name.trim(),
        latitude,
        longitude,
        permitRequired: permit,
        visibility,
        ...(speciesIds.length > 0 ? { species: speciesIds } : {}),
      })
      if (result.error) failure = describePinError(result.error)
      else pinId = result.pinId
    } catch {
      failure = describePinError(null)
    }
    savingRef.current = false
    if (!failure) reload()
    if (!failure && photosRef.current.length > 0) {
      // The pin exists now. From here on Save is gone, so the pin cannot be created twice, and
      // photos are uploaded only for this pin id. A failed create_pin never reaches this point.
      pinIdRef.current = pinId ?? ''
      if (mounted.current) setCreatedPinId(pinId ?? '')
      updatePhotos((current) => current.map((p) => ({ ...p, status: 'waiting' })))
      if (mounted.current) setSaving(false)
      if (pinId) await runUploads()
      else
        updatePhotos((current) =>
          current.map((p) => ({ ...p, status: 'failed', message: "The photo couldn't be uploaded. Please try again." })),
        )
      return
    }
    if (!mounted.current) return
    setSaving(false)
    if (failure) setError(failure)
    else setSaved(true)
  }

  const created = createdPinId !== null
  const doneCount = photos.filter((p) => p.status === 'done').length
  const failedCount = photos.filter((p) => p.status === 'failed').length
  const running = uploading || photos.some((p) => p.status === 'uploading' || p.status === 'processing' || p.status === 'waiting')
  const canRetry = failedCount > 0 && !running && Boolean(createdPinId)

  let summary = 'Fishing spot saved.'
  if (created && photos.length > 0) {
    if (running) summary = 'Fishing spot saved. Adding photos…'
    else if (failedCount > 0) summary = `Fishing spot saved. ${doneCount} of ${photos.length} photos were added.`
    else summary = `Fishing spot saved. ${plural(doneCount)} ${doneCount === 1 ? 'was' : 'were'} added.`
  }

  return (
    <div
      className="pin-panel pin-form"
      role="dialog"
      aria-labelledby="pin-form-title"
      tabIndex={-1}
      ref={panelRef}
    >
      <h2 id="pin-form-title" className="pin-panel__title">
        Add Fishing Spot
      </h2>
      {saved || created ? (
        <>
          <p role="status">{summary}</p>
          {created && photos.length > 0 && (
            <ul className="pin-photos__status" aria-label="Photo upload progress">
              {photos.map((photo, index) => (
                <li key={photo.key}>
                  Photo {index + 1}:{' '}
                  {photo.status === 'failed'
                    ? `Failed. ${photo.message ?? ''}`.trim()
                    : photo.status === 'ready'
                      ? 'Waiting'
                      : STATUS_TEXT[photo.status]}
                </li>
              ))}
            </ul>
          )}
          {confirmClose && (
            <div className="pin-form__confirm" role="alertdialog" aria-label="Close while uploading">
              <p>{CLOSE_WHILE_UPLOADING_MESSAGE}</p>
              <div className="pin-form__actions">
                <button type="button" className="pin-panel__button" onClick={onClose}>
                  Close anyway
                </button>
                <button type="button" className="pin-panel__button" onClick={() => setConfirmClose(false)}>
                  Keep waiting
                </button>
              </div>
            </div>
          )}
          <div className="pin-form__actions">
            {canRetry && (
              <button type="button" className="pin-panel__button" onClick={() => void runUploads()}>
                Retry failed photos
              </button>
            )}
            <button type="button" className="pin-panel__button" onClick={requestClose}>
              Close
            </button>
          </div>
        </>
      ) : (
        <form className="pin-form__fields" onSubmit={onSubmit} noValidate>
          <label>
            Place name
            <input
              ref={nameRef}
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="off"
              required
            />
          </label>
          <p className="pin-form__position">
            Position: <span data-testid="pin-position">{formatPosition(latitude, longitude)}</span>
          </p>
          <fieldset className="pin-form__permit">
            <legend>Fishing permit required?</legend>
            {PERMIT_OPTIONS.map((option) => (
              <label key={option.value} className="pin-form__radio">
                <input
                  type="radio"
                  name="permit_required"
                  value={option.value}
                  checked={permit === option.value}
                  onChange={() => setPermit(option.value)}
                />
                {option.label}
              </label>
            ))}
          </fieldset>
          <fieldset className="pin-form__permit">
            <legend>Visibility</legend>
            <label className="pin-form__radio">
              <input
                type="radio"
                name="visibility"
                value="private"
                checked={visibility === 'private'}
                onChange={() => setVisibility('private')}
              />
              Private (default)
            </label>
            <label className="pin-form__radio">
              <input
                type="radio"
                name="visibility"
                value="public"
                checked={visibility === 'public'}
                onChange={() => setVisibility('public')}
              />
              Public
            </label>
          </fieldset>
          {speciesBackend && <SpeciesPicker value={speciesIds} onChange={setSpeciesIds} />}
          {imagesBackend && (
            <div className="pin-photos">
              <label>
                Photos (optional)
                <input
                  type="file"
                  multiple
                  accept="image/*"
                  disabled={photosFull}
                  onChange={onPickPhotos}
                  data-testid="pin-photo-input"
                />
              </label>
              {photosFull && <p className="pin-form__hint">{PHOTO_LIMIT_MESSAGE}</p>}
              {preparing > 0 && <p role="status">Preparing photos…</p>}
              {photoProblems.length > 0 && (
                <ul className="pin-photos__problems" aria-label="Photo problems">
                  {photoProblems.map((text) => (
                    <li key={text} className="pin-panel__error">
                      {text}
                    </li>
                  ))}
                </ul>
              )}
              {photos.length > 0 && (
                <ul className="pin-photos__list" aria-label="Selected photos">
                  {photos.map((photo, index) => (
                    <li key={photo.key} className="pin-photos__item">
                      <img src={photo.previewUrl} alt={`Photo ${index + 1} preview`} />
                      <span className="pin-photos__number" aria-hidden="true">
                        {index + 1}
                      </span>
                      <button
                        type="button"
                        className="pin-photos__remove"
                        aria-label={`Remove photo ${index + 1}`}
                        onClick={() => removePhoto(photo.key)}
                      >
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {visibility === 'public' && <p className="pin-form__notice">{PUBLICATION_NOTICE}</p>}
          <div className="pin-form__actions">
            <button type="submit" className="pin-panel__button" disabled={saving || preparing > 0}>
              {saving ? 'Saving…' : 'Save fishing spot'}
            </button>
            <button type="button" className="pin-panel__button" onClick={onClose} disabled={saving}>
              Cancel
            </button>
          </div>
        </form>
      )}
      <p className="pin-panel__error" role="alert">
        {error}
      </p>
    </div>
  )
}
