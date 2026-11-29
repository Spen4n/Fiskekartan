import { useEffect, useRef, useState } from 'react'
import { tr } from './labels'
import type { ModerationApi } from './moderationApi'

export default function Authenticator({ api, onVerified }: { api: ModerationApi; onVerified: () => void }) {
  const [factors, setFactors] = useState<string[] | null>(null)
  const [factor, setFactor] = useState('')
  const [setup, setSetup] = useState<{ id: string; qr: string; secret: string } | null>(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [retry, setRetry] = useState(0)
  const alive = useRef(false)
  const verifying = useRef(false)
  const pendingFactor = useRef<string | null>(null)
  useEffect(() => {
    alive.current = true
    let current = true
    api.factors().then(ids => { if (current) { setFactors(ids); setFactor(ids[0] ?? '') } }, () => { if (current) setError(tr('Could not load authenticators.', 'Kunde inte läsa autentiseringsappar.')) })
    return () => { current = false; alive.current = false }
  }, [api, retry])
  useEffect(() => () => { if (pendingFactor.current && !verifying.current) void api.cancelEnrollment(pendingFactor.current).catch(() => { }) }, [api])
  const enroll = async () => {
    if (busy) return
    setBusy(true); setError('')
    try {
      const enrollment = await api.enroll()
      if (!alive.current) { void api.cancelEnrollment(enrollment.id).catch(() => { }); return }
      pendingFactor.current = enrollment.id
      setSetup(enrollment); setFactor(enrollment.id)
    } catch { if (alive.current) setError(tr('Could not set up the authenticator.', 'Kunde inte konfigurera autentiseringsappen.')) }
    finally { if (alive.current) setBusy(false) }
  }
  const verify = async () => {
    if (busy || !factor) return
    setBusy(true); setError('')
    verifying.current = true
    try {
      await api.verify(factor, code)
      pendingFactor.current = null
      if (alive.current) { setSetup(null); setCode(''); onVerified() }
    } catch {
      if (!alive.current && pendingFactor.current) void api.cancelEnrollment(pendingFactor.current).catch(() => { })
      if (alive.current) setError(tr('The code could not be verified. Try the current six-digit code.', 'Koden kunde inte verifieras. Prova den aktuella sexsiffriga koden.'))
    }
    finally { verifying.current = false; if (alive.current) setBusy(false) }
  }
  return <div>
    <p>{tr('Use a code from your authenticator app.', 'Använd en kod från din autentiseringsapp.')}</p>
    {factors && !factors.length && !setup && <button disabled={busy} onClick={() => void enroll()}>{tr('Set up authenticator', 'Konfigurera autentiseringsapp')}</button>}
    {setup && <><p>{tr('Scan this code or enter the setup key in your app.', 'Skanna koden eller skriv in nyckeln i din app.')}</p>
      <img className="mod-qr" alt={tr('Authenticator QR code', 'QR-kod för autentisering')} src={setup.qr} /><code>{setup.secret}</code></>}
    {factor && <form onSubmit={e => { e.preventDefault(); void verify() }}>
      {factors && factors.length > 1 && <label>{tr('Authenticator', 'Autentiseringsapp')}<select value={factor} onChange={e => setFactor(e.target.value)}>{factors.map((id, i) => <option key={id} value={id}>{i + 1}</option>)}</select></label>}
      <label>{tr('Six-digit code', 'Sexsiffrig kod')}<input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={e => setCode(e.target.value)} /></label>
      <button disabled={busy || !/^\d{6}$/.test(code)}>{tr('Verify', 'Verifiera')}</button>
    </form>}
    {error && <p role="alert">{error}</p>}
    {!factors && error && <button onClick={() => { setError(''); setRetry(n => n + 1) }}>{tr('Retry', 'Försök igen')}</button>}
  </div>
}
