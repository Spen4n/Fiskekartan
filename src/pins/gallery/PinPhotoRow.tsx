import { useEffect, useState } from 'react'
import type { PinImageSlot } from '../../supabase/backend'
import { usePinImagesBackend } from './PinImagesContext'
import '../pins.css'

interface Loaded {
  pinId: string
  slots: PinImageSlot[]
  urls: Record<string, string>
}

/**
 * Compact row of thumbnails for one pin, in slot order. Active images get a signed read URL (10
 * minutes), all of them from ONE batch call. The owner's reserved slots show as "Processing…".
 * Row-level security and Storage policies decide what the caller may see; nothing is hidden only
 * in the UI. Renders nothing while loading, on errors and when there are no photos.
 */
export default function PinPhotoRow({ pinId, onOpen }: { pinId: string; onOpen: (url: string) => void }) {
  const backend = usePinImagesBackend()
  const [loaded, setLoaded] = useState<Loaded | null>(null)

  useEffect(() => {
    if (!backend) return
    let current = true
    ;(async () => {
      const listed = await backend.listPinImages(pinId)
      if (!current || listed.error || !listed.slots) return
      const slots = listed.slots
      const active = slots.filter((s) => s.state === 'active').map((s) => s.imageId)
      let urls: Record<string, string> = {}
      if (active.length > 0) {
        const signed = await backend.getImageUrls(active)
        if (!current) return
        if (!signed.error && signed.urls) urls = signed.urls
      }
      setLoaded({ pinId, slots, urls })
    })().catch(() => {})
    return () => {
      current = false
    }
  }, [backend, pinId])

  if (!loaded || loaded.pinId !== pinId) return null
  const items = loaded.slots.filter((s) => s.state === 'reserved' || loaded.urls[s.imageId])
  if (items.length === 0) return null

  return (
    <ul className="pin-photos__row" aria-label="Photos">
      {items.map((slot, index) => {
        const url = loaded.urls[slot.imageId]
        return (
          <li key={slot.imageId} className="pin-photos__thumb">
            {slot.state === 'active' && url ? (
              <button type="button" aria-label={`Open photo ${index + 1}`} onClick={() => onOpen(url)}>
                <img src={url} alt="" loading="lazy" />
              </button>
            ) : (
              <span className="pin-photos__processing">Processing…</span>
            )}
          </li>
        )
      })}
    </ul>
  )
}
