import { useEffect, useRef, useState } from 'react'
import { useOwnPins } from '../OwnPinsContext'
import { useFavourites } from './FavouritesContext'

interface Props {
  pinId: string
  kind: 'foreign' | 'own' | 'copy'
  /** A row in My Favourites is already known to be saved. */
  listed?: boolean
  onChanged?(saved: boolean): void
}

function failureText(error: unknown): string {
  const code = error && typeof error === 'object' && 'code' in error ? error.code : null
  if (code === 'FK001') return 'Your daily limit for new favourite copies has been reached.'
  if (code === 'P0002') return 'This fishing spot is no longer available to save.'
  if (code === '28000' || code === '42501') return 'Sign in again to manage your favourites.'
  return 'The change could not be saved. Please try again.'
}

export default function FavouriteAction({ pinId, kind, listed = false, onChanged }: Props) {
  const { backend, notify } = useFavourites()
  const { reload } = useOwnPins(false)
  const known = listed || kind === 'copy'
  // undefined means the membership is still unknown; null is a confirmed unsaved spot.
  const [savedId, setSavedId] = useState<string | null | undefined>(known ? pinId : undefined)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const locked = useRef(false)
  const alive = useRef(false)
  const pending = useRef<{ wanted: boolean } | null>(null)
  useEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])
  useEffect(() => {
    if (!backend || known) return
    let current = true
    backend.savedId(pinId).then(id => {
      if (current) setSavedId(id)
    }, () => { if (current) setError('Your favourite status could not be loaded.') })
    return () => { current = false }
  }, [backend, known, pinId])

  function committed(id: string | null) {
    pending.current = null
    reload()
    notify(id ? 'Saved to My Favourites.' : 'Removed from My Favourites.')
    if (alive.current) {
      setSavedId(id)
      setConfirm(false)
      setError('')
      onChanged?.(id !== null)
    }
  }

  async function readBack(reason?: unknown) {
    if (!backend) return
    try {
      const id = await backend.savedId(pinId)
      const write = pending.current
      if (write && (id !== null) === write.wanted) { committed(id); return }
      pending.current = null
      if (alive.current) {
        setSavedId(id)
        setError(write ? failureText(reason) : '')
        setConfirm(false)
      }
    } catch {
      if (alive.current) {
        setSavedId(undefined)
        setConfirm(false)
        setError('Could not confirm your favourite status. Check the status before trying again.')
      }
    }
  }

  async function submit(checkOnly = false) {
    if (!backend || locked.current) return
    locked.current = true
    setBusy(true)
    setError('')
    try {
      if (checkOnly) { await readBack(); return }
      if (savedId === undefined) return
      const wanted = savedId === null
      pending.current = { wanted }
      if (wanted && kind === 'foreign') committed(await backend.saveCopy(pinId))
      else {
        // Removing via an original passes the saved copy's id, never its original's id.
        await backend.setOwned(savedId ?? pinId, wanted)
        committed(wanted ? pinId : null)
      }
    } catch (failure) {
      // A duplicate, a race in another tab or a lost response may mean the
      // transaction already committed. Only a server read can confirm the outcome.
      await readBack(failure)
    } finally {
      locked.current = false
      if (alive.current) setBusy(false)
    }
  }

  if (!backend) return <p className="favourite-action">Favourites are unavailable.</p>
  return <div className="favourite-action">
    {confirm ? <div role="alertdialog" aria-label="Remove from favourites" onKeyDown={event => {
      if (event.key === 'Escape') { event.stopPropagation(); if (!busy) setConfirm(false) }
    }}>
      <p>{kind === 'own' ? 'Remove the favourite mark from your fishing spot?' :
        'Remove your private copy, including its notes and any photos you added to it? Only your copy will be removed.'}</p>
      <div className="pin-form__actions">
        <button type="button" className="pin-panel__button" autoFocus disabled={busy} onClick={() => setConfirm(false)}>Cancel</button>
        <button type="button" className="pin-panel__button" disabled={busy} onClick={() => void submit()}>Confirm removal</button>
      </div>
    </div> : savedId === undefined ? (
      error ? <button type="button" className="pin-panel__button" disabled={busy} onClick={() => void submit(true)}>Check favourite status</button>
        : <span role="status">Checking favourites…</span>
    ) : <button type="button" className="pin-panel__button" disabled={busy} onClick={() => {
      if (savedId) { setError(''); setConfirm(true) }
      else void submit()
    }}>{savedId ? 'Remove from favourites' : 'Add to favourites'}</button>}
    {error && <p role="alert">{error}</p>}
  </div>
}
