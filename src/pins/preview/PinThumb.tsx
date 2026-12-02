import { useEffect, useRef, useState } from 'react'
import type { PinDesign } from '../../pin-design/types'
import { acquirePinThumbnails, cachedPinThumbnail, requestPinThumbnail } from './pinThumbnails'

/**
 * Small static 3D pin beside a list row name. A neutral placeholder shows until the image is ready.
 * Nothing is rendered until the thumbnail scrolls into view; there is no canvas or WebGL context per row.
 */
export default function PinThumb({ design }: { design: PinDesign | undefined }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [visible, setVisible] = useState(() => typeof IntersectionObserver !== 'function')
  const [shown, setShown] = useState<{ design: PinDesign; url: string } | null>(null)

  useEffect(() => acquirePinThumbnails(), [])
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (typeof IntersectionObserver !== 'function') return
    const observer = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) setVisible(true)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (!design || !visible) return
    let current = true
    requestPinThumbnail(design).then(url => { if (current && url) setShown({ design, url }) })
    return () => { current = false }
  }, [design, visible])

  const url = design ? (shown?.design === design ? shown.url : cachedPinThumbnail(design)) : null
  return <span ref={ref} className="pin-thumb" aria-hidden="true">
    {url ? <img src={url} alt="" width={36} height={36} draggable={false} /> : null}
  </span>
}
