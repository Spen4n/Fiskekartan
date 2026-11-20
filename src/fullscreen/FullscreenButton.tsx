import { useFullscreen } from './FullscreenContext'
import './FullscreenButton.css'

/** The one global fullscreen control. Render it once at the app root. */
export default function FullscreenButton() {
  const { supported, active, message, toggle } = useFullscreen()
  if (!supported) return null
  return (
    <>
      <button
        type="button"
        className="fullscreen-button"
        data-global-control=""
        aria-label={active ? 'Exit fullscreen' : 'Enter fullscreen'}
        aria-pressed={active}
        onClick={toggle}
      >
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
          {active ? <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /> : <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />}
        </svg>
      </button>
      <p className="fullscreen-status" role="status" aria-live="polite">
        {message}
      </p>
    </>
  )
}
