import { useEffect } from 'react'
import '../pins.css'

/** Minimal full-size overlay for one photo. Escape or the Close button closes it. */
export default function PhotoViewer({ url, onClose }: { url: string; onClose: () => void }) {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div className="pin-photo-viewer" role="dialog" aria-label="Photo">
      <img src={url} alt="Fishing spot photo" />
      <button type="button" className="pin-panel__button" onClick={onClose} autoFocus>
        Close photo
      </button>
    </div>
  )
}
