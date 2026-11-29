import { useEffect, useRef, useState } from 'react'
import { describePinError, type OwnPin } from '../api'
import { PUBLICATION_NOTICE } from '../forms/publicationNotice'
import { useOwnPins } from '../OwnPinsContext'
import '../pins.css'

/**
 * "Make public" / "Make private" for the owner's normal pins, in the pin info card. Making a pin
 * public asks for confirmation and shows the publication notice first (D-20, Requirement 10.12).
 * The server decides (restricted areas, publish quota); its answer is shown as a plain message.
 * Mount with `key={pin.id}` so the state resets when another pin is opened.
 */
export default function PinVisibilityControl({ pin }: { pin: Pick<OwnPin, 'id' | 'pinType' | 'visibility'> }) {
  const { backend, reload } = useOwnPins(false)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const busyRef = useRef(false)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  if (!backend || pin.pinType !== 'normal') return null
  const toPublic = pin.visibility === 'private'

  async function apply() {
    if (!backend || busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError(null)
    let failure: string | null = null
    try {
      const result = await backend.setPinVisibility(pin.id, toPublic ? 'public' : 'private')
      if (result.error) failure = describePinError(result.error)
    } catch {
      failure = describePinError(null)
    }
    busyRef.current = false
    if (!failure) reload()
    if (!mounted.current) return
    setBusy(false)
    setConfirming(false)
    setError(failure)
  }

  return (
    <div className="pin-info__visibility">
      {confirming ? (
        <>
          <p className="pin-form__notice">{PUBLICATION_NOTICE}</p>
          <div className="pin-form__actions">
            <button type="button" className="pin-panel__button" disabled={busy} onClick={() => void apply()}>
              Yes, make public
            </button>
            <button type="button" className="pin-panel__button" disabled={busy} onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </div>
        </>
      ) : (
        <button
          type="button"
          className="pin-panel__button"
          disabled={busy}
          onClick={() => {
            setError(null)
            if (toPublic) setConfirming(true)
            else void apply()
          }}
        >
          {toPublic ? 'Make public' : 'Make private'}
        </button>
      )}
      {error && (
        <p className="pin-panel__error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
