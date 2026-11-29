import { useEffect, useRef, useState } from 'react'
import { useViewOnMap } from '../map/MapNavigationContext'
import { usePinImagesBackend } from '../pins/gallery/PinImagesContext'
import { useOwnPins } from '../pins/OwnPinsContext'
import { actions, categories, errorText, label, statuses, tr } from './labels'
import type { CaseDetail, Decision, Impact, ModerationApi, Removal } from './moderationApi'

function EvidenceImages({ ids, reported }: { ids: string[]; reported: string | null }) {
  const images = usePinImagesBackend()
  const imageKey = ids.join(',')
  const [urls, setUrls] = useState<Record<string, string>>({})
  useEffect(() => {
    let current = true
    const load = () => {
      if (images && imageKey) images.getImageUrls(imageKey.split(',')).then(r => {
        if (current) setUrls(r.error ? {} : r.urls ?? {})
      }, () => { if (current) setUrls({}) })
    }
    load()
    const timer = setInterval(load, 540_000)
    return () => { current = false; clearInterval(timer) }
  }, [images, imageKey])
  return <div className="mod-photos">{ids.map((id, i) => <figure key={id}>
    {urls[id] && <a href={urls[id]} target="_blank" rel="noreferrer"><img src={urls[id]} alt={tr('Photo', 'Bild') + ' ' + (i + 1)} /></a>}
    <figcaption>{reported === id ? tr('Reported photo', 'Rapporterad bild') : tr('Photo', 'Bild') + ' ' + (i + 1)}</figcaption>
  </figure>)}</div>
}
export default function CaseReview({ id, api, admin, back, open, refresh, close }: { id: number; api: ModerationApi; admin: boolean; back: () => void; open: (id: number) => void; refresh: () => void; close: () => void }) {
  const [page, setPage] = useState<CaseDetail | null>(null)
  const [round, setRound] = useState(0)
  const [before, setBefore] = useState<number | null>(null)
  const [reason, setReason] = useState('')
  const [impact, setImpact] = useState<Impact | null>(null)
  const [phrase, setPhrase] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const { available, viewOnMap } = useViewOnMap()
  const { reload } = useOwnPins(false)
  const revision = useRef('')
  useEffect(() => {
    let current: AbortController | undefined
    const load = () => {
      current?.abort()
      if (document.hidden) {
        setPage(null)
        setImpact(null)
        return
      }
      const req = new AbortController()
      current = req
      api.detail(id, before, req.signal).then(result => {
        if (req.signal.aborted) return
        const next = result.version + ':' + result.target_stamp
        if (revision.current !== next) {
          setImpact(null)
          setPhrase('')
          revision.current = next
        }
        setPage(result)
      }, e => {
        if (!req.signal.aborted) {
          setPage(null)
          setImpact(null)
          setError(errorText(e))
        }
      })
    }
    load()
    const timer = setInterval(load, 45_000)
    window.addEventListener('focus', load)
    document.addEventListener('visibilitychange', load)
    return () => {
      current?.abort()
      clearInterval(timer)
      window.removeEventListener('focus', load)
      document.removeEventListener('visibilitychange', load)
    }
  }, [id, before, round, api])
  const update = () => { setPage(null); setBefore(null); setRound(n => n + 1); setImpact(null); setPhrase(''); refresh() }
  async function perform(action: () => Promise<void>, destructive = false) {
    if (busy) return
    setBusy(true); setError('')
    try { await action() } catch (e) {
      const known = e && typeof e === 'object' && 'message' in e && ['permission_denied', 'case_changed', 'impact_changed', 'target_unavailable', 'confirmation_invalid'].includes(String(e.message))
      setError(destructive && !known ? tr('The outcome could not be confirmed. Check the case status before trying again.', 'Utfallet kunde inte bekräftas. Kontrollera ärendestatus innan du försöker igen.') : errorText(e))
      update()
    }
    finally { setBusy(false) }
  }
  const review = (action: Decision) => page && void perform(async () => { await api.review(page, action, reason); setReason(''); update() })
  const prepare = (action: Removal) => page && void perform(async () => {
    const stamp = revision.current
    const result = await api.prepare(page, action)
    if (stamp === revision.current && !document.hidden) {
      setPhrase('')
      setImpact(result)
    }
  })
  const execute = () => impact && void perform(async () => { await api.execute(id, impact.token, phrase, reason); setReason(''); reload(); update() }, true)
  const active = page && (page.status === 'new' || page.status === 'in_review')
  const reportedPresent = page?.image_id ? page.content?.images.includes(page.image_id) : !!page?.content
  return <div>
    <button onClick={back}>{tr('Back to cases', 'Till ärendena')}</button>
    {error && <p role="alert">{error}</p>}
    {!page && !error && <p role="status">{tr('Loading…', 'Läser in…')}</p>}
    {!page && error && <button onClick={() => { setError(''); update() }}>{tr('Reload', 'Läs in igen')}</button>}
    {page && <>
      <h3>#{id} · {page.content?.name ?? tr('Unavailable spot', 'Otillgänglig plats')}</h3>
      <p>{label(statuses[page.status])} · {new Date(page.opened_at).toLocaleString()} {page.escalated && tr('· Escalated', '· Eskalerat')}</p>
      <small>{tr('Spot ID', 'Plats-ID')} {page.pin_id}{page.image_id && <><br />{tr('Reported photo ID', 'Rapporterat bild-ID')} {page.image_id}</>}</small>
      {page.content && <>
        <p>{tr('Created by', 'Skapad av')} <strong>{page.content.creator}</strong></p>
        {page.content.description && <p>{page.content.description}</p>}
        <EvidenceImages ids={page.content.images} reported={page.image_id} />
        {available && <button onClick={() => { close(); viewOnMap({ latitude: page.content!.latitude, longitude: page.content!.longitude, pinId: page.pin_id }) }}>{tr('View on map', 'Visa på kartan')}</button>}
      </>}
      {page.image_id && !reportedPresent && <p>{tr('The reported photo is no longer publicly available here.', 'Den rapporterade bilden är inte längre offentligt tillgänglig här.')}</p>}
      <h3>{tr('Reports', 'Rapporter')}</h3>
      {page.reports.map(r => <article key={r.id}><strong>{label(categories[r.category])}</strong> · {r.guest ? tr('Guest', 'Gäst') : tr('Member', 'Medlem')} · {new Date(r.sent_at).toLocaleString()}
        {r.message && <p>{r.message}</p>}</article>)}
      <div className="mod-actions">
        {before !== null && <button onClick={() => setBefore(null)}>{tr('Latest reports', 'Senaste rapporterna')}</button>}
        {page.reports.length === 25 && <button onClick={() => setBefore(page.reports[24].id)}>{tr('Older reports', 'Äldre rapporter')}</button>}
      </div>
      {page.history.length > 0 && <details><summary>{tr('Earlier cases for this target', 'Tidigare ärenden för objektet')}</summary>
        {page.history.map(h => <button key={h.id} onClick={() => open(h.id)}>#{h.id} · {label(statuses[h.status])}</button>)}</details>}
      {page.audit.length > 0 && <details><summary>{tr('Decision log', 'Beslutslogg')}</summary>{page.audit.map(a => <article key={a.id}>
        <strong>{label(actions[a.action])}</strong> · {new Date(a.at).toLocaleString()}<br /><small>{tr('Staff ID', 'Handläggar-ID')} {a.actor}</small>
        {a.reason && <p>{a.reason}</p>}{a.affected !== null && <p>{tr('Affected', 'Berörda')} {a.affected}</p>}</article>)}</details>}
      {active && <>
        <label>{tr('Internal reason', 'Intern motivering')}<textarea maxLength={500} value={reason} onChange={e => setReason(e.target.value)} /></label>
        {!impact && <><div className="mod-actions">
          {page.status === 'new' && <button disabled={busy} onClick={() => review('review')}>{label(actions.review)}</button>}
          {!page.escalated && <button disabled={busy} onClick={() => review('escalate')}>{label(actions.escalate)}</button>}
          <button disabled={busy} onClick={() => review('dismiss')}>{label(actions.dismiss)}</button>
        </div>
          {admin && page.allowed_actions.length > 0 && <fieldset><legend>{tr('Permanent actions', 'Permanenta åtgärder')}</legend>
            <div className="mod-actions">{page.allowed_actions.map(a =>
              <button className="mod-danger" key={a} disabled={busy} onClick={() => prepare(a)}>{label(actions[a])}</button>)}</div></fieldset>}</>}
        {impact && admin && <fieldset className="mod-confirm"><legend>{label(actions[impact.action])}</legend>
          <strong>{impact.name}</strong>
          {impact.state === 'withdrawn' && <p>{tr('The reported original is no longer publicly readable. This decision uses the earlier public report.', 'Det rapporterade originalet är inte längre offentligt läsbart. Beslutet utgår från den tidigare rapporten.')}</p>}
          {impact.state === 'removed' && <p>{tr('The original has already been deleted. Only surviving copies or references listed below can be affected.', 'Originalet har redan raderats. Endast kvarvarande kopior eller referenser nedan kan beröras.')}</p>}
          <p><small>{impact.pin}{impact.image && <> · {impact.image}</>}</small></p>
          {impact.action === 'delete_copies' && <p>{tr('Other users’ saved copies to delete', 'Andra användares sparade kopior som raderas')}: <strong>{impact.copies}</strong>. {tr('Their private notes and attached photos are affected.', 'Deras privata anteckningar och tillhörande bilder berörs.')}</p>}
          {impact.action === 'delete_pin' && <p>{tr('Saved copies kept', 'Sparade kopior som behålls')}: {impact.copies}. {tr('Photos uploaded to the original are removed everywhere.', 'Bilder uppladdade till originalet tas bort överallt.')}</p>}
          {impact.action === 'delete_image' && <p>{tr('Image references removed across all spots', 'Bildreferenser som tas bort på alla platser')}: {impact.references}.</p>}
          {impact.action === 'unlink_image' && <p>{tr('Only the reference on this spot is removed.', 'Bildreferensen tas bort från denna plats.')}</p>}
          <p>{tr('This cannot be undone in Fiskekartan. Enter an internal reason above.', 'Åtgärden kan inte ångras i Fiskekartan. Ange en intern motivering ovan.')}</p>
          {impact.phrase && <label>{tr('Type', 'Skriv')} <strong>{impact.phrase}</strong><input value={phrase} autoComplete="off" onChange={e => setPhrase(e.target.value)} /></label>}
          <div className="mod-actions"><button className="mod-danger" disabled={busy || !reason.trim() || (!!impact.phrase && phrase !== impact.phrase)} onClick={execute}>{tr('Confirm permanent action', 'Bekräfta permanent åtgärd')}</button>
            <button disabled={busy} onClick={() => setImpact(null)}>{tr('Cancel', 'Avbryt')}</button></div>
        </fieldset>}
      </>}
      <button disabled={busy} onClick={() => { setError(''); update() }}>{tr('Refresh case', 'Uppdatera ärende')}</button>
    </>}
  </div>
}
