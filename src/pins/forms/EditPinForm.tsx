/**
 * Edit dialog of the pin popup (owner only). Edits name, fishing permit, description, private note,
 * fish species and (normal pins only) visibility. Position and photos are not edited here.
 *
 * Only changed parts are saved, in this order: pin fields (direct UPDATE) -> private note
 * (upsert / delete when empty) -> species (set_pin_species) -> visibility (set_pin_visibility).
 * A failed part does not stop the others; the dialog names every part that was not saved and keeps
 * those edits so Save can be tried again. A favourite copy has no visibility part: copies stay
 * private (Requirement 14.7) and every other field may be edited (Requirement 14.8).
 */
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useAuth } from '../../auth'
import { useSpeciesBackend } from '../../species/SpeciesContext'
import { describePinError, SESSION_MESSAGE, type PermitRequired, type PinVisibility } from '../api'
import { useOwnPins } from '../OwnPinsContext'
import { usePinPopupBackend } from '../popup/PinPopupContext'
import SpeciesPicker from '../species/SpeciesPicker'
import { LongTextField, PermitFieldset, VisibilityFieldset } from './PinFormFields'
import { PUBLICATION_NOTICE } from './publicationNotice'
import { validatePinForm } from './validation'
import '../pins.css'

export interface EditPinValues {
  name: string
  permitRequired: PermitRequired
  description: string
  note: string
  speciesIds: number[]
  visibility: PinVisibility
}

export interface EditPinFormProps {
  pinId: string
  pinType: 'normal' | 'favorite'
  /** Current saved values (read by the popup before the pencil is shown). */
  initial: EditPinValues
  /** At least one part was saved: the popup reloads its data and the own pins. */
  onSaved: () => void
  onClose: () => void
}

export const DISCARD_CONFIRM_TEXT = 'Discard your changes?'
export const COPY_NOTICE = 'This is your saved copy. Changes affect only your copy, not the original.'

type Part = 'details' | 'note' | 'species' | 'visibility'
const PART_LABEL: Record<Part, string> = {
  details: 'Name, permit and description',
  note: 'Private notes',
  species: 'Fish species',
  visibility: 'Visibility',
}

const sameIds = (a: number[], b: number[]) => a.length === b.length && a.every((id, i) => id === b[i])

export default function EditPinForm({ pinId, pinType, initial, onSaved, onClose }: EditPinFormProps) {
  const auth = useAuth()
  const popupBackend = usePinPopupBackend()
  const { backend: pinsBackend } = useOwnPins()
  const speciesBackend = useSpeciesBackend()
  const [baseline, setBaseline] = useState<EditPinValues>(initial)
  const [name, setName] = useState(initial.name)
  const [permit, setPermit] = useState<PermitRequired>(initial.permitRequired)
  const [description, setDescription] = useState(initial.description)
  const [note, setNote] = useState(initial.note)
  const [speciesIds, setSpeciesIds] = useState(initial.speciesIds)
  const [visibility, setVisibility] = useState(initial.visibility)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const savingRef = useRef(false)
  const mounted = useRef(true)
  const nameRef = useRef<HTMLInputElement>(null)
  const isCopy = pinType === 'favorite'

  const detailsDirty =
    name.trim() !== baseline.name.trim() ||
    permit !== baseline.permitRequired ||
    description.trim() !== baseline.description.trim()
  const noteDirty = note.trim() !== baseline.note.trim()
  const speciesDirty = Boolean(speciesBackend) && !sameIds(speciesIds, baseline.speciesIds)
  const visibilityDirty = !isCopy && visibility !== baseline.visibility
  const dirty = detailsDirty || noteDirty || speciesDirty || visibilityDirty

  const dirtyRef = useRef(dirty)
  const confirmRef = useRef(false)
  useEffect(() => {
    dirtyRef.current = dirty
    confirmRef.current = confirmDiscard
  }, [dirty, confirmDiscard])

  useEffect(() => {
    mounted.current = true
    nameRef.current?.focus()
    return () => {
      mounted.current = false
    }
  }, [])

  function requestClose() {
    if (savingRef.current) return
    if (dirtyRef.current) setConfirmDiscard(true)
    else onClose()
  }
  const requestCloseRef = useRef(requestClose)
  useEffect(() => {
    requestCloseRef.current = requestClose
  })
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (savingRef.current) return
      // The inner layer (the discard question) closes first.
      if (confirmRef.current) setConfirmDiscard(false)
      else requestCloseRef.current()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    if (savingRef.current || !dirty) return
    setError(null)
    const problem = validatePinForm({ name, permitRequired: permit })
    if (problem) {
      setError(problem)
      return
    }
    if (auth.status !== 'signed-in' || !popupBackend) {
      setError(SESSION_MESSAGE)
      return
    }
    savingRef.current = true
    setSaving(true)

    const failures: string[] = []
    const saved: Part[] = []
    const next = { ...baseline }
    const run = async (part: Part, call: () => Promise<{ error: Parameters<typeof describePinError>[0] }>) => {
      let message: string | null = null
      try {
        const result = await call()
        if (result.error) message = describePinError(result.error)
      } catch {
        message = describePinError(null)
      }
      if (message) failures.push(`${PART_LABEL[part]} wasn't saved. ${message}`)
      else saved.push(part)
    }

    if (detailsDirty) {
      await run('details', () =>
        popupBackend.updatePin(pinId, {
          ...(name.trim() !== baseline.name.trim() ? { name: name.trim() } : {}),
          ...(permit !== baseline.permitRequired ? { permitRequired: permit } : {}),
          ...(description.trim() !== baseline.description.trim() ? { description: description.trim() || null } : {}),
        }),
      )
      if (saved.includes('details')) {
        next.name = name.trim()
        next.permitRequired = permit
        next.description = description.trim()
      }
    }
    if (noteDirty) {
      await run('note', () => popupBackend.savePrivateNote(pinId, note.trim() === '' ? null : note.trim()))
      if (saved.includes('note')) next.note = note.trim()
    }
    if (speciesDirty) {
      await run('species', () => popupBackend.setPinSpecies(pinId, speciesIds))
      if (saved.includes('species')) next.speciesIds = speciesIds
    }
    if (visibilityDirty) {
      await run('visibility', async () =>
        pinsBackend ? pinsBackend.setPinVisibility(pinId, visibility) : { error: { code: 'not_authenticated' } },
      )
      if (saved.includes('visibility')) next.visibility = visibility
    }

    savingRef.current = false
    if (saved.length > 0) onSaved()
    if (!mounted.current) return
    setSaving(false)
    setBaseline(next)
    if (failures.length === 0) {
      onClose()
      return
    }
    setError(saved.length > 0 ? `${failures.join(' ')} Your other changes were saved.` : failures.join(' '))
  }

  return (
    <div className="pin-popup__overlay">
      <div className="pin-popup__edit pin-form" role="dialog" aria-labelledby="pin-edit-title" aria-modal="true">
        <h3 id="pin-edit-title" className="pin-popup__confirm-title">
          Edit fishing spot
        </h3>
        {isCopy && <p className="pin-form__hint">{COPY_NOTICE}</p>}
        <form className="pin-form__fields" onSubmit={onSubmit} noValidate>
          <label>
            Place name
            <input ref={nameRef} type="text" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" required />
          </label>
          <PermitFieldset value={permit} onChange={setPermit} name="edit_permit_required" />
          {!isCopy && <VisibilityFieldset value={visibility} onChange={setVisibility} name="edit_visibility" />}
          {!isCopy && visibility === 'public' && baseline.visibility === 'private' && (
            <p className="pin-form__notice">{PUBLICATION_NOTICE}</p>
          )}
          <LongTextField kind="description" label="Description" value={description} onChange={setDescription} />
          <LongTextField kind="note" label="Private notes" value={note} onChange={setNote} />
          {speciesBackend && <SpeciesPicker value={speciesIds} onChange={setSpeciesIds} />}
          {confirmDiscard && (
            <div className="pin-form__confirm" role="alertdialog" aria-label="Discard changes">
              <p>{DISCARD_CONFIRM_TEXT}</p>
              <div className="pin-form__actions">
                <button type="button" className="pin-popup__button pin-popup__button--danger" onClick={onClose}>
                  Discard
                </button>
                <button type="button" className="pin-popup__button" onClick={() => setConfirmDiscard(false)}>
                  Keep editing
                </button>
              </div>
            </div>
          )}
          <div className="pin-form__actions">
            <button type="submit" className="pin-popup__button" disabled={saving || !dirty}>
              {saving ? 'Saving…' : 'Save changes'}
            </button>
            <button type="button" className="pin-popup__button" onClick={requestClose} disabled={saving}>
              Cancel
            </button>
          </div>
        </form>
        <p className="pin-popup__error" role="alert">
          {error}
        </p>
      </div>
    </div>
  )
}
