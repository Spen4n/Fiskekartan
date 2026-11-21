import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useAuth } from '../../auth'
import { describePinError, SESSION_MESSAGE, type PermitRequired, type PinVisibility } from '../api'
import { useSpeciesBackend } from '../../species/SpeciesContext'
import { useOwnPins } from '../OwnPinsContext'
import SpeciesPicker from '../species/SpeciesPicker'
import { PUBLICATION_NOTICE } from './publicationNotice'
import { formatPosition, validatePinForm } from './validation'
import '../pins.css'

export interface CreatePinFormProps {
  latitude: number
  longitude: number
  /**
   * Visibility sent to `create_pin`. Only 'private' is offered in this version. When a visibility
   * choice is added later, it sets this value; the publication notice below then shows for 'public'
   * (Requirement 10.12) with no further change here.
   */
  visibility?: PinVisibility
  onClose: () => void
}

const PERMIT_OPTIONS: ReadonlyArray<{ value: PermitRequired; label: string }> = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
  { value: 'unknown', label: "Don't know" },
]

export default function CreatePinForm({
  latitude,
  longitude,
  visibility = 'private',
  onClose,
}: CreatePinFormProps) {
  const auth = useAuth()
  const { backend, reload } = useOwnPins()
  const speciesBackend = useSpeciesBackend()
  const [speciesIds, setSpeciesIds] = useState<number[]>([])
  const panelRef = useRef<HTMLDivElement>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const [name, setName] = useState('')
  const [permit, setPermit] = useState<PermitRequired | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const mounted = useRef(true)
  const savingRef = useRef(false)

  useEffect(() => {
    mounted.current = true
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    nameRef.current?.focus()
    return () => {
      mounted.current = false
      opener?.focus()
    }
  }, [])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !savingRef.current) onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    if (savingRef.current || saved) return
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
    } catch {
      failure = describePinError(null)
    }
    savingRef.current = false
    if (!failure) reload()
    if (!mounted.current) return
    setSaving(false)
    if (failure) setError(failure)
    else setSaved(true)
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
      {saved ? (
        <>
          <p role="status">Fishing spot saved.</p>
          <button type="button" className="pin-panel__button" onClick={onClose}>
            Close
          </button>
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
          {speciesBackend && <SpeciesPicker value={speciesIds} onChange={setSpeciesIds} />}
          {visibility === 'public' && <p className="pin-form__notice">{PUBLICATION_NOTICE}</p>}
          <div className="pin-form__actions">
            <button type="submit" className="pin-panel__button" disabled={saving}>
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
