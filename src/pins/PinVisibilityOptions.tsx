import { useRef, useState, type FormEvent } from 'react'
import { tr } from '../moderation/labels'
import type { PinVisibility } from '../supabase/backend'
import { usePinVisibilityPreference } from './usePinVisibilityPreference'

export default function PinVisibilityOptions({ userId }: { userId: string }) {
  const preference = usePinVisibilityPreference(userId)
  const [choice, setChoice] = useState<PinVisibility | null>(null)
  // undefined uses the initial read. A lost acknowledgement makes even that old value uncertain.
  const [confirmed, setConfirmed] = useState<PinVisibility | null>()
  const [feedback, setFeedback] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const saving = useRef(false)
  const savedValue = confirmed === undefined ? preference.value : confirmed
  const selected = choice ?? savedValue

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!preference.backend || !choice || saving.current || choice === savedValue) return
    saving.current = true
    setFeedback('saving')
    try {
      await preference.backend.saveDefaultVisibility(userId, choice)
      setConfirmed(choice)
      setChoice(null)
      setFeedback('saved')
    } catch {
      setConfirmed(null)
      setFeedback('error')
    } finally {
      saving.current = false
    }
  }

  return <form onSubmit={save}>
    <label>
      {tr('Default visibility for new fishing spots', 'Förvald synlighet för nya fiskeplatser')}
      <select value={selected ?? ''} disabled={preference.loading || !preference.backend || feedback === 'saving'}
        onChange={event => {
          setChoice(event.target.value === 'public' ? 'public' : 'private')
          setFeedback('idle')
        }}>
        {!selected && <option value="" disabled>{preference.loading ? tr('Loading…', 'Läser in…') : tr('Choose visibility', 'Välj synlighet')}</option>}
        <option value="private">{tr('Private', 'Privat')}</option>
        <option value="public">{tr('Public', 'Offentlig')}</option>
      </select>
    </label>
    {selected === 'public' && <p>{tr(
      'Anyone, including guests, can see the exact coordinates of spots you save as public.',
      'Alla, även gäster, kan se de exakta koordinaterna för fiskeplatser som du sparar som offentliga.',
    )}</p>}
    {preference.failed && confirmed === undefined && <p role="alert">
      {tr('Could not load your saved default.', 'Kunde inte läsa din sparade standardinställning.')}
      {preference.backend && <button type="button" disabled={feedback === 'saving'} onClick={preference.retry}>{tr('Retry', 'Försök igen')}</button>}
    </p>}
    <button type="submit" disabled={!choice || choice === savedValue || preference.loading || feedback === 'saving'}>
      {tr('Save default visibility', 'Spara förvald synlighet')}
    </button>
    {feedback === 'saved' && <p role="status">{tr('Default visibility saved.', 'Förvald synlighet sparades.')}</p>}
    {feedback === 'error' && <p role="alert">{tr(
      'Could not confirm the saved default. Try again or reopen Options to check.',
      'Det gick inte att bekräfta att inställningen sparades. Försök igen eller öppna inställningarna på nytt.',
    )}</p>}
  </form>
}
