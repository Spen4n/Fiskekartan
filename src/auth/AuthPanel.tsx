import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import PinCreator from '../pin-creator/PinCreator'
import { useAuth } from './AuthContext'
import { validateSignIn, validateSignUp } from './validation'
import './AuthPanel.css'

export interface AuthPanelProps {
  onClose: () => void
}

type Mode = 'sign-in' | 'sign-up'

export default function AuthPanel({ onClose }: AuthPanelProps) {
  const auth = useAuth()
  const panelRef = useRef<HTMLDivElement>(null)
  const [mode, setMode] = useState<Mode>('sign-in')
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [creatorOpen, setCreatorOpen] = useState(false)
  const closeCreator = useCallback(() => setCreatorOpen(false), [])

  // Focus the panel on open and give focus back to the opener on close.
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    panelRef.current?.focus()
    return () => opener?.focus()
  }, [])

  // While the Pin Creator is open it handles Escape itself.
  useEffect(() => {
    if (creatorOpen) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose, creatorOpen])

  function switchMode(next: Mode) {
    setMode(next)
    setError(null)
    setNotice(null)
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setError(null)
    setNotice(null)
    const problem =
      mode === 'sign-up'
        ? validateSignUp({ username, email: email.trim(), password })
        : validateSignIn(email.trim(), password)
    if (problem) {
      setError(problem)
      return
    }
    setBusy(true)
    const failure =
      mode === 'sign-up'
        ? await auth.signUp(username, email.trim(), password)
        : await auth.signIn(email.trim(), password)
    setBusy(false)
    if (failure) {
      setError(failure)
      return
    }
    setPassword('')
    if (mode === 'sign-up') setNotice('Check your email to confirm your account.')
  }

  async function onSignOut() {
    setError(null)
    const failure = await auth.signOut()
    if (failure) setError(failure)
  }

  let body
  if (!auth.configured) {
    body = <p>Sign-in is not configured.</p>
  } else if (auth.status === 'loading') {
    body = <p>Loading…</p>
  } else if (auth.status === 'signed-in') {
    body = (
      <>
        <p className="auth-panel__who">Signed in as {auth.username ?? auth.email ?? 'your account'}</p>
        <button type="button" className="auth-panel__button" onClick={() => setCreatorOpen(true)}>
          Edit Pin Design
        </button>{' '}
        <button type="button" className="auth-panel__button" onClick={onSignOut}>
          Sign out
        </button>
      </>
    )
  } else if (notice) {
    body = (
      <>
        <p>{notice}</p>
        <button type="button" className="auth-panel__button" onClick={() => switchMode('sign-in')}>
          Back to sign in
        </button>
      </>
    )
  } else {
    body = (
      <>
        <div className="auth-panel__tabs">
          <button
            type="button"
            className="auth-panel__tab"
            aria-pressed={mode === 'sign-in'}
            onClick={() => switchMode('sign-in')}
          >
            Sign in
          </button>
          <button
            type="button"
            className="auth-panel__tab"
            aria-pressed={mode === 'sign-up'}
            onClick={() => switchMode('sign-up')}
          >
            Sign up
          </button>
        </div>
        <form className="auth-panel__form" onSubmit={onSubmit} noValidate>
          {mode === 'sign-up' && (
            <label>
              Username
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                maxLength={20}
                aria-describedby="auth-username-hint"
              />
              <span id="auth-username-hint" className="auth-panel__hint">
                3 to 20 letters, digits or underscores.
              </span>
            </label>
          )}
          <label>
            Email
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
            />
          </label>
          <label>
            Password
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === 'sign-up' ? 'new-password' : 'current-password'}
            />
          </label>
          <button type="submit" className="auth-panel__button" disabled={busy}>
            {mode === 'sign-up' ? 'Create account' : 'Sign in'}
          </button>
        </form>
      </>
    )
  }

  return (
    <>
      <div
        className="auth-panel"
        role="dialog"
        aria-labelledby="auth-panel-title"
        tabIndex={-1}
        ref={panelRef}
      >
        <h2 id="auth-panel-title" className="auth-panel__title">
          My Profile
        </h2>
        {body}
        <p className="auth-panel__error" role="alert">
          {error}
        </p>
        <button type="button" className="auth-panel__close" onClick={onClose}>
          Close
        </button>
      </div>
      {creatorOpen && auth.status === 'signed-in' && <PinCreator onClose={closeCreator} />}
    </>
  )
}
