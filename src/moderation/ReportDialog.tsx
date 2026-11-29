import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../auth'
import { useModeration } from './ModerationContext'
import { categories, errorText, label, tr } from './labels'
import type { Category } from './moderationApi'
import ModDialog from './ModDialog'

export default function ReportDialog({ pin, image, name, photoUrl, close }: { pin: string; image: string | null; name: string; photoUrl?:string; close: () => void }) {
  const { api, refresh } = useModeration()
  const { userId } = useAuth()
  const [category, setCategory] = useState<Category>('illegal')
  const [description, setDescription] = useState('')
  const [state, setState] = useState<'editing' | 'sending' | 'sent'>('editing')
  const [error, setError] = useState('')
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [])
  const send = async () => {
    if (!api || pending.current) return
    const request = new AbortController()
    pending.current = request
    setState('sending'); setError('')
    try {
      await api.report(pin, image, category, description, !userId, request.signal)
      if (!request.signal.aborted) { setState('sent'); refresh() }
    } catch (e) { if (!request.signal.aborted) { setError(errorText(e)); setState('editing') } }
    finally { if (pending.current === request) pending.current = null }
  }
  return <ModDialog title={image ? tr('Report photo', 'Rapportera bild') : tr('Report fishing spot', 'Rapportera fiskeplats')} close={close}>
    <p><strong>{name}</strong></p>
    {state === 'sent' ? <><p role="status">{tr('Thank you. Your report has been submitted.', 'Tack. Din rapport har skickats.')}</p><button onClick={close}>{tr('Done', 'Klar')}</button></> :
      <form onSubmit={e => { e.preventDefault(); void send() }}>
        {image && photoUrl && <img className="mod-reported-photo" src={photoUrl} alt={tr('Photo being reported','Bilden som rapporteras')}/>}
        {image && <small>{tr('Photo ID', 'Bild-ID')} {image}</small>}
        <label>{tr('Reason', 'Orsak')}<select value={category} onChange={e => setCategory(e.target.value as Category)}>
          {(Object.keys(categories) as Category[]).filter(c => userId || c === 'illegal' || c === 'privacy').map(c => <option key={c} value={c}>{label(categories[c])}</option>)}
        </select></label>
        <label>{tr('Description (optional)', 'Beskrivning (valfri)')}<textarea maxLength={800} value={description} onChange={e => setDescription(e.target.value)} /></label>
        {error && <p role="alert">{error}</p>}
        <button disabled={state === 'sending'}>{state === 'sending' ? tr('Sending…', 'Skickar…') : tr('Send report', 'Skicka rapport')}</button>
      </form>}
  </ModDialog>
}
