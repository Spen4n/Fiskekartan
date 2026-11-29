import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useAuth } from '../../auth'
import { describePinError, SESSION_MESSAGE, type PermitRequired, type PinVisibility } from '../api'
import { useSpeciesBackend } from '../../species/SpeciesContext'
import { usePinImagesBackend } from '../gallery/PinImagesContext'
import { usePinPhotos } from '../gallery/usePinPhotos'
import { PhotoPicker, PhotoProgress } from '../gallery/PinPhotoQueue'
import { usePinVisibilityPreference } from '../usePinVisibilityPreference'
import { useOwnPins } from '../OwnPinsContext'
import SpeciesPicker from '../species/SpeciesPicker'
import {
  DESCRIPTION_HELP,
  LongTextField,
  MAX_DESCRIPTION,
  MAX_NOTE,
  NOTE_HELP,
  PermitFieldset,
  PermitInfoField,
  VisibilityFieldset,
} from './PinFormFields'
import { PUBLICATION_NOTICE } from './publicationNotice'
import { formatPosition, validatePinForm } from './validation'
import '../pins.css'

export interface CreatePinFormProps {
  latitude: number
  longitude: number
  /** An explicit initial choice takes precedence over the account preference. */
  visibility?: PinVisibility
  /** Keep entered fields and queued photos while the user checks the draft on the map. */
  reviewingPosition?: boolean
  onAdjustPosition?: () => void
  onClose: () => void
}

export { DESCRIPTION_HELP, MAX_DESCRIPTION, MAX_NOTE, NOTE_HELP }

export { MAX_PHOTOS, PHOTO_LIMIT_MESSAGE } from '../gallery/usePinPhotos'
export const CLOSE_WHILE_UPLOADING_MESSAGE = 'Uploads are still running. Close anyway?'

function plural(n: number): string {
  return n === 1 ? '1 photo' : `${n} photos`
}

export default function CreatePinForm({
  latitude,
  longitude,
  visibility: initialVisibility,
  reviewingPosition = false,
  onAdjustPosition,
  onClose,
}: CreatePinFormProps) {
  const auth = useAuth()
  const { backend, reload } = useOwnPins(false)
  const speciesBackend = useSpeciesBackend()
  const imagesBackend = usePinImagesBackend()
  const [speciesIds, setSpeciesIds] = useState<number[]>([])
  const panelRef = useRef<HTMLDivElement>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [note, setNote] = useState('')
  const [permit, setPermit] = useState<PermitRequired | null>(null)
  const [permitInfo, setPermitInfo] = useState('')
  const [choice, setChoice] = useState<PinVisibility | null>(initialVisibility ?? null)
  const preference = usePinVisibilityPreference(choice === null && !reviewingPosition ? auth.userId : null)
  const visibility = choice ?? preference.value ?? 'private'
  const awaitingDefault = choice === null && preference.loading
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const mounted = useRef(true)
  const savingRef = useRef(false)

  const queue = usePinPhotos(imagesBackend)
  const { photos, preparing, uploading, uploadingRef } = queue
  const pinIdRef = useRef<string | null>(null)
  // Same value as pinIdRef, for rendering: the pin id once create_pin succeeded with photos ('' if unknown).
  const [createdPinId, setCreatedPinId] = useState<string | null>(null)
  const [confirmClose, setConfirmClose] = useState(false)

  const requestClose = useCallback(() => {
    if (uploadingRef.current) setConfirmClose(true)
    else onClose()
  }, [onClose, uploadingRef])

  useEffect(() => {
    mounted.current = true
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    return () => {
      mounted.current = false
      opener?.focus()
    }
  }, [])

  useEffect(() => {
    if (!reviewingPosition) nameRef.current?.focus()
  }, [reviewingPosition])

  useEffect(() => {
    if (reviewingPosition) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !savingRef.current) requestClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [requestClose, reviewingPosition])

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    if (reviewingPosition || awaitingDefault || savingRef.current || saved || pinIdRef.current || preparing > 0) return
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
    setChoice(visibility)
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
        ...(permitInfo.trim() ? { permitInfo: permitInfo.trim() } : {}),
        visibility,
        ...(speciesIds.length > 0 ? { species: speciesIds } : {}),
        ...(description.trim() ? { description: description.trim() } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      })
      if (result.error) failure = describePinError(result.error)
      else pinId = result.pinId
    } catch {
      failure = describePinError(null)
    }
    savingRef.current = false
    if (!failure) reload()
    if (!failure && photos.length > 0) {
      // The pin exists now. From here on Save is gone, so the pin cannot be created twice, and
      // photos are uploaded only for this pin id. A failed create_pin never reaches this point.
      pinIdRef.current = pinId ?? ''
      if (mounted.current) setCreatedPinId(pinId ?? '')
      if (mounted.current) setSaving(false)
      await queue.startUploads(pinId ?? '')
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
      hidden={reviewingPosition}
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
            <PhotoProgress photos={photos} />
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
              <button type="button" className="pin-panel__button" onClick={() => void queue.runUploads(createdPinId!)}>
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
          {onAdjustPosition && <button type="button" className="pin-panel__button" disabled={saving}
            onClick={() => {
              if (!awaitingDefault) setChoice(visibility)
              onAdjustPosition()
            }}>Adjust on map</button>}
          <PermitFieldset value={permit} onChange={setPermit} />
          <PermitInfoField value={permitInfo} onChange={setPermitInfo} />
          <VisibilityFieldset value={visibility} onChange={setChoice} disabled={saving} />
          {awaitingDefault && <p className="pin-form__hint">Loading your default visibility. You can choose a visibility now.</p>}
          {choice === null && preference.failed && <p className="pin-form__hint">Your default visibility could not be loaded. Private is preselected.</p>}
          <LongTextField kind="description" label="Description (optional)" value={description} onChange={setDescription} />
          <LongTextField kind="note" label="Private notes (optional)" value={note} onChange={setNote} />
          {speciesBackend && <SpeciesPicker value={speciesIds} onChange={setSpeciesIds} />}
          {imagesBackend && (
            <PhotoPicker queue={queue} disabled={saving} />
          )}
          {visibility === 'public' && <p className="pin-form__notice">{PUBLICATION_NOTICE}</p>}
          <div className="pin-form__actions">
            <button type="submit" className="pin-panel__button" disabled={saving || preparing > 0 || awaitingDefault}>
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
