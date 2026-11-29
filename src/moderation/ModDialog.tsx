import { useEffect, useId, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { tr } from './labels'
import './moderation.css'

export default function ModDialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const titleId = useId()
  const root = useRef<HTMLElement>(null)
  const onClose = useRef(close)
  useEffect(() => { onClose.current = close }, [close])
  useEffect(() => {
    const previous = document.activeElement
    root.current?.focus()
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); onClose.current(); return }
      if (event.key !== 'Tab') return
      const items = root.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [href]')
      if (!items?.length) return
      const first = items[0], last = items[items.length - 1]
      if (event.shiftKey && (document.activeElement === first || document.activeElement === root.current)) {
        event.preventDefault(); last.focus()
      } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', key, true)
    return () => { document.removeEventListener('keydown', key, true); if (previous instanceof HTMLElement && previous.isConnected) previous.focus() }
  }, [])
  return createPortal(<div className="mod-overlay"><section ref={root} className="mod-panel" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
    <header><h2 id={titleId}>{title}</h2><button onClick={close} aria-label={tr('Close', 'Stäng')}>×</button></header>{children}
  </section></div>, document.body)
}
