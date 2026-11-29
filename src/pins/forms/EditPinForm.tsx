import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useAuth } from '../../auth'
import { useSpeciesBackend } from '../../species/SpeciesContext'
import type { EditPhotoSlot, PinEdit } from '../../supabase/backend'
import { describePinError, GENERIC_PIN_ERROR_MESSAGE, SESSION_MESSAGE, type PermitRequired, type PinVisibility } from '../api'
import { usePinImagesBackend } from '../gallery/PinImagesContext'
import { MAX_PHOTOS, usePinPhotos } from '../gallery/usePinPhotos'
import { PhotoPicker, PhotoProgress } from '../gallery/PinPhotoQueue'
import { usePinPopupBackend } from '../popup/PinPopupContext'
import SpeciesPicker from '../species/SpeciesPicker'
import { EditPinPhotos } from './EditPinPhotos'
import { samePhotoSlot, useEditPhotoSlots } from './useEditPhotoSlots'
import { LongTextField, PermitFieldset, PermitInfoField, VisibilityFieldset } from './PinFormFields'
import { PUBLICATION_NOTICE } from './publicationNotice'
import { validatePinForm } from './validation'
import '../pins.css'

export interface EditPinValues {
  updatedAt: string
  name: string
  permitRequired: PermitRequired
  permitInfo: string
  description: string
  note: string
  speciesIds: number[]
  visibility: PinVisibility
}

export interface EditPinFormProps {
  pinId: string
  pinType: 'normal' | 'favorite'
  initial: EditPinValues
  onSaved: () => void
  onClose: () => void
}

export const DISCARD_CONFIRM_TEXT = 'Discard your changes?'
export const COPY_NOTICE = 'This is your saved copy. Changes affect only your copy, not the original.'
const UNKNOWN_RESULT = "Could not confirm the save or the spot’s visibility. Retry the same save or reopen the spot to check."

export default function EditPinForm({ pinId, pinType, initial, onSaved, onClose }: EditPinFormProps) {
  const auth = useAuth()
  const backend = usePinPopupBackend()
  const images = usePinImagesBackend()
  const speciesBackend = useSpeciesBackend()
  const [base] = useState(initial)
  const [name, setName] = useState(base.name)
  const [permit, setPermit] = useState(base.permitRequired)
  const [permitInfo, setPermitInfo] = useState(base.permitInfo)
  const [description, setDescription] = useState(base.description)
  const [note, setNote] = useState(base.note)
  const [speciesIds, setSpeciesIds] = useState(base.speciesIds)
  const [visibility, setVisibility] = useState(base.visibility)
  const [removed, setRemoved] = useState<EditPhotoSlot[]>([])
  const [confirmPhoto, setConfirmPhoto] = useState<EditPhotoSlot | null>(null)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [committed, setCommitted] = useState(false)
  const [reloadNeeded, setReloadNeeded] = useState(false)
  const savingRef = useRef(false)
  const attempt = useRef<{ key: string; id: string } | null>(null)
  const mounted = useRef(true)
  const nameRef = useRef<HTMLInputElement>(null)
  const gallery = useEditPhotoSlots(pinId, backend, images)
  const occupied = gallery.slots?.filter(slot =>
    !removed.some(s => samePhotoSlot(s, slot)),
  ).length ?? MAX_PHOTOS
  const queue = usePinPhotos(images, occupied)
  const isCopy = pinType === 'favorite'

  const changes: PinEdit['changes'] = {}
  if (name.trim() !== base.name.trim()) changes.name = name.trim()
  if (permit !== base.permitRequired) changes.permit_required = permit
  if (permitInfo !== base.permitInfo && permitInfo.trim() !== base.permitInfo) changes.permit_info = permitInfo.trim() || null
  if (description.trim() !== base.description.trim()) changes.description = description.trim() || null
  if (note.trim() !== base.note.trim()) changes.note = note.trim() || null
  if (speciesBackend && (speciesIds.length !== base.speciesIds.length || speciesIds.some((id, i) => id !== base.speciesIds[i]))) {
    changes.species = speciesIds
  }
  const dirty = Object.keys(changes).length > 0 || visibility !== base.visibility ||
    removed.length > 0 || queue.photos.length > 0 || queue.preparing > 0

  useEffect(() => {
    mounted.current = true
    nameRef.current?.focus()
    return () => { mounted.current = false }
  }, [])

  function close() {
    if (committed || reloadNeeded) onSaved()
    onClose()
  }
  function requestClose() {
    if (savingRef.current || queue.uploadingRef.current) return
    if (confirmPhoto) setConfirmPhoto(null)
    else if (confirmDiscard) setConfirmDiscard(false)
    else if (dirty && !committed) setConfirmDiscard(true)
    else close()
  }
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') requestClose() }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  })

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    if (savingRef.current || committed || !dirty || queue.preparing || confirmDiscard || confirmPhoto) return
    const problem = validatePinForm({ name, permitRequired: permit })
    if (problem) {
      setError(problem)
      return
    }
    if (auth.status !== 'signed-in' || !backend) {
      setError(SESSION_MESSAGE)
      return
    }
    const edit = {
      expectedUpdatedAt: base.updatedAt, visibility, changes,
      removeImages: removed.flatMap(s => s.imageId ? [s.imageId] : []),
      releaseSlots: removed.filter(s => s.state === 'unavailable').map(s => s.sortOrder),
      photoSizes: queue.photos.map(p => p.blob.size),
    }
    const key = JSON.stringify([edit, queue.photos.map(p => p.key)])
    savingRef.current = true
    setSaving(true)
    setError('')
    try {
      if (attempt.current?.key !== key) attempt.current = { key, id: crypto.randomUUID() }
      const result = await backend.savePinEdit(pinId, { ...edit, editId: attempt.current.id })
      if (!mounted.current) return
      if (result.error || !result.imageIds || result.imageIds.length !== queue.photos.length) {
        const known = result.error && describePinError(result.error)
        setError(known && known !== GENERIC_PIN_ERROR_MESSAGE ? known : UNKNOWN_RESULT)
        setReloadNeeded(true)
        return
      }
      if (result.imageIds.length === 0) {
        onSaved()
        onClose()
        return
      }
      setCommitted(true)
      await queue.startUploads(pinId, result.imageIds)
    } catch {
      if (mounted.current) {
        setError(UNKNOWN_RESULT)
        setReloadNeeded(true)
      }
    } finally {
      savingRef.current = false
      if (mounted.current) setSaving(false)
    }
  }

  return (
    <div className="pin-popup__overlay">
      <div className="pin-popup__edit pin-form" role="dialog" aria-labelledby="pin-edit-title" aria-modal="true">
        <h3 id="pin-edit-title" className="pin-popup__confirm-title">Edit fishing spot</h3>
        {isCopy && <p className="pin-form__hint">{COPY_NOTICE}</p>}
        {committed ? (
          <>
            <p role="status">Spot saved as {visibility}. {queue.photos.filter(p => p.status === 'done').length} of {queue.photos.length} photos added.</p>
            {removed.length > 0 && <p>The confirmed photo removals have been saved.</p>}
            <PhotoProgress photos={queue.photos} />
            {queue.photos.some(p => p.status === 'failed' && p.retryable === false) &&
              <p>Reopen the editor to review the slots and choose a replacement file.</p>}
            <div className="pin-form__actions">
              {queue.photos.some(p => p.status === 'failed' && p.retryable !== false) &&
                <button type="button" className="pin-popup__button" disabled={saving || queue.uploading} onClick={() => void queue.runUploads(pinId)}>Retry failed photos</button>}
              <button type="button" className="pin-popup__button" disabled={saving || queue.uploading} onClick={close}>Close</button>
            </div>
          </>
        ) : (
          <form onSubmit={onSubmit} noValidate>
            <fieldset className="pin-form__fields pin-edit__fields" disabled={saving || confirmDiscard || !!confirmPhoto}>
              <label>Place name
                <input ref={nameRef} value={name} type="text" onChange={e => setName(e.target.value)} autoComplete="off" required />
              </label>
              <PermitFieldset value={permit} onChange={setPermit} name="edit_permit_required" />
              <PermitInfoField value={permitInfo} onChange={setPermitInfo} />
              {!isCopy && <VisibilityFieldset value={visibility} onChange={setVisibility} name="edit_visibility" />}
              {!isCopy && visibility === 'public' && base.visibility === 'private' && <p className="pin-form__notice">{PUBLICATION_NOTICE}</p>}
              <LongTextField kind="description" label="Description" value={description} onChange={setDescription} />
              <LongTextField kind="note" label="Private notes" value={note} onChange={setNote} />
              {speciesBackend && <SpeciesPicker value={speciesIds} onChange={setSpeciesIds} />}
              {images && <>
                <EditPinPhotos gallery={gallery} removed={removed} onRemove={setConfirmPhoto}
                  onUndo={slot => setRemoved(current => current.filter(s => !samePhotoSlot(s, slot)))}
                  canUndo={occupied + queue.photos.length + queue.preparing < MAX_PHOTOS} />
                {gallery.slots && <PhotoPicker queue={queue} />}
              </>}
            </fieldset>
            {confirmPhoto && (
              <div className="pin-form__confirm" role="alertdialog" aria-label="Remove photo">
                <p>{confirmPhoto.state === 'unavailable' ? 'Release this inherited slot? The photo will no longer return to this copy if the original becomes public.'
                  : confirmPhoto.state === 'reserved' ? 'Cancel this unfinished upload when you save?'
                  : 'Remove this photo from this fishing spot when you save? Other copies keep their reference.'}</p>
                <button type="button" className="pin-popup__button pin-popup__button--danger" onClick={() => { setRemoved(current => [...current, confirmPhoto]); setConfirmPhoto(null) }}>Confirm removal</button>
                <button type="button" className="pin-popup__button" onClick={() => setConfirmPhoto(null)}>Keep photo</button>
              </div>
            )}
            {confirmDiscard && (
              <div className="pin-form__confirm" role="alertdialog" aria-label="Discard changes">
                <p>{DISCARD_CONFIRM_TEXT}</p>
                <button type="button" className="pin-popup__button pin-popup__button--danger" onClick={close}>Discard</button>
                <button type="button" className="pin-popup__button" onClick={() => setConfirmDiscard(false)}>Keep editing</button>
              </div>
            )}
            <div className="pin-form__actions">
              <button type="submit" className="pin-popup__button" disabled={saving || !dirty || !!queue.preparing || confirmDiscard || !!confirmPhoto}>
                {saving ? 'Saving…' : 'Save changes'}
              </button>
              <button type="button" className="pin-popup__button" onClick={requestClose} disabled={saving || confirmDiscard || !!confirmPhoto}>Cancel</button>
              {reloadNeeded && <button type="button" className="pin-popup__button" disabled={saving} onClick={close}>Close and reload saved spot</button>}
            </div>
          </form>
        )}
        <p className="pin-popup__error" role="alert">{error}</p>
      </div>
    </div>
  )
}
