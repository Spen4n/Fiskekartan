import { useEffect, useState } from 'react'
import { actions, errorText, label, statuses, tr } from './labels'
import type { AuditEntry, CaseRow, CaseStatus, ModerationApi } from './moderationApi'
import { useModeration } from './ModerationContext'
import Authenticator from './Authenticator'
import CaseReview from './CaseReview'
import ModDialog from './ModDialog'

function Roles({ api }: { api: ModerationApi }) {
  const [user, setUser] = useState(''), [reason, setReason] = useState(''), [grant, setGrant] = useState(true)
  const [busy, setBusy] = useState(false), [message, setMessage] = useState('')
  const submit = async () => {
    if (busy) return
    setBusy(true); setMessage('')
    try { await api.moderator(user.trim(), grant, reason); setMessage(tr('Role updated.', 'Rollen har uppdaterats.')); setUser(''); setReason('') }
    catch (e) { setMessage(errorText(e)) } finally { setBusy(false) }
  }
  return <details><summary>{tr('Moderator roles', 'Moderatorroller')}</summary><form onSubmit={e => { e.preventDefault(); void submit() }}>
    <label>{tr('Account ID', 'Konto-ID')}<input required pattern="[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" value={user} onChange={e => setUser(e.target.value)} /></label>
    <select aria-label={tr('Role action', 'Rollåtgärd')} value={grant ? 'grant' : 'revoke'} onChange={e => setGrant(e.target.value === 'grant')}><option value="grant">{label(actions.grant_moderator)}</option><option value="revoke">{label(actions.revoke_moderator)}</option></select>
    <label>{tr('Reason', 'Motivering')}<input required maxLength={500} value={reason} onChange={e => setReason(e.target.value)} /></label>
    <button disabled={busy || !reason.trim()}>{tr('Apply role change', 'Genomför rolländring')}</button><p role="status">{message}</p>
  </form></details>
}
function AuditLog({ api, openCase }: { api: ModerationApi; openCase: (id: number) => void }) {
  const [visible, setVisible] = useState(false), [before, setBefore] = useState<number | null>(null)
  const [entries, setEntries] = useState<AuditEntry[]>([]), [error, setError] = useState('')
  useEffect(() => {
    if (!visible) return
    const req = new AbortController()
    api.audit(before, req.signal).then(r => { if (!req.signal.aborted) { setEntries(r); setError('') } },
      e => { if (!req.signal.aborted) { setEntries([]); setError(errorText(e)) } })
    return () => req.abort()
  }, [api, visible, before])
  return <details onToggle={e => setVisible(e.currentTarget.open)}><summary>{tr('Administrative log', 'Administrativ logg')}</summary>
    {error && <p role="alert">{error}</p>}
    {entries.map(e => <article key={e.id}><strong>{label(actions[e.action])}</strong> · {new Date(e.at).toLocaleString()}
      <small>{tr('Staff ID', 'Handläggar-ID')} {e.actor}</small>
      <small>{tr('Target', 'Objekt')} {e.subject_id ?? e.image_id ?? e.pin_id}</small><p>{e.reason}</p>
      {e.case_id !== null && <button onClick={() => openCase(e.case_id!)}>#{e.case_id}</button>}</article>)}
    {before !== null && <button onClick={() => setBefore(null)}>{tr('Newest', 'Senaste')}</button>}
    {entries.length === 25 && <button onClick={() => setBefore(entries[24].id)}>{tr('Earlier entries', 'Äldre loggposter')}</button>}
  </details>
}
export default function Administration({ close }: { close: () => void }) {
  const { api, access, refresh } = useModeration()
  const [id, setId] = useState<number | null>(null), [filter, setFilter] = useState<CaseStatus | ''>('')
  const [before, setBefore] = useState<number | null>(null), [rows, setRows] = useState<CaseRow[]>([])
  const [error, setError] = useState(''), [round, setRound] = useState(0)
  const [loading, setLoading] = useState(true)
  const stamp = JSON.stringify(access?.counts)
  useEffect(() => {
    if (!api || !access?.verified || id !== null) return
    const req = new AbortController()
    api.list(filter, before, req.signal).then(r => { if (!req.signal.aborted) { setRows(r); setError(''); setLoading(false) } },
      e => { if (!req.signal.aborted) { setRows([]); setError(errorText(e)); setLoading(false) } })
    return () => req.abort()
  }, [api, access?.verified, filter, before, id, round, stamp])
  if (!api || !access?.role) return null
  const counts = access.counts ?? {}
  const reload = () => { refresh(); setRound(n => n + 1) }
  return <ModDialog title={tr('Administration', 'Administration')} close={close}>
    {!access.verified ? <Authenticator api={api} onVerified={refresh} /> : id !== null ?
      <CaseReview key={id + access.role} id={id} api={api} admin={access.role === 'admin'} close={close} back={() => { setId(null); reload() }} open={setId} refresh={reload} /> : <>
        <div className="mod-counts">{(Object.keys(statuses) as CaseStatus[]).map(s => <div key={s}><strong>{counts[s]?.cases ?? 0}</strong> {label(statuses[s])}<small>{counts[s]?.reports ?? 0} {tr('reports', 'rapporter')}</small></div>)}</div>
        <p>{tr('Closed cases', 'Avslutade ärenden')} · {(counts.dismissed?.cases ?? 0) + (counts.resolved?.cases ?? 0)}</p>
        <label>{tr('Case status', 'Ärendestatus')}<select value={filter} onChange={e => { setLoading(true); setRows([]); setBefore(null); setFilter(e.target.value as CaseStatus | '') }}>
          <option value="">{tr('All cases', 'Alla ärenden')}</option>{(Object.keys(statuses) as CaseStatus[]).map(s => <option key={s} value={s}>{label(statuses[s])}</option>)}</select></label>
        {error && <p role="alert">{error}</p>}
        <ul className="mod-queue">{rows.map(c => <li key={c.id}><button onClick={() => setId(c.id)}><strong>#{c.id} · {c.name ?? tr('Unavailable spot', 'Otillgänglig plats')}</strong>
          <small>{c.image_id ? tr('Photo', 'Bild') : tr('Fishing spot', 'Fiskeplats')} · {label(statuses[c.status])} · {c.reports} {tr('reports', 'rapporter')} {c.escalated && tr('· Escalated', '· Eskalerat')}</small></button></li>)}</ul>
        {loading && <p role="status">{tr('Loading…', 'Läser in…')}</p>}
        {!loading && !rows.length && !error && <p>{tr('No cases on this page.', 'Inga ärenden på denna sida.')}</p>}
        <div className="mod-actions"><button onClick={reload}>{tr('Refresh', 'Uppdatera')}</button>
          {before !== null && <button onClick={() => setBefore(null)}>{tr('Newest', 'Senaste')}</button>}
          {rows.length === 25 && <button onClick={() => setBefore(rows[24].id)}>{tr('Older cases', 'Äldre ärenden')}</button>}</div>
        {access.role === 'admin' && <><Roles api={api} /><AuditLog api={api} openCase={setId} /></>}
      </>}
  </ModDialog>
}
