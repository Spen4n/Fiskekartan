import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import PinHoverPreview from './PinHoverPreview'
import { placeBeside } from './placeBeside'
import { usePinHoverData } from './usePinHoverData'
import './pinHover.css'

const ENTER_MS = 250
const LEAVE_MS = 100

export interface HoverRowPin { id: string; name: string; isOwn: boolean; visibility: 'private' | 'public' }

function RowCard({ pin, anchor }: { pin: HoverRowPin; anchor: HTMLElement }) {
  const data = usePinHoverData(pin.id, { isOwn: pin.isOwn })
  const ref = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const card = ref.current!
    const layout = () => {
      const a = anchor.getBoundingClientRect()
      const width = card.offsetWidth || 336
      const height = card.offsetHeight
      const { left, top } = placeBeside(a, { width, height }, { width: window.innerWidth, height: window.innerHeight })
      card.style.left = left + 'px'
      card.style.top = top + 'px'
      card.style.visibility = 'visible'
    }
    layout()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(layout) : null
    observer?.observe(card)
    window.addEventListener('resize', layout)
    return () => { observer?.disconnect(); window.removeEventListener('resize', layout) }
  }, [anchor, data])
  return <aside ref={ref} className="pin-hover-card" role="tooltip" aria-label="Fishing spot preview">
    <PinHoverPreview name={pin.name} permit={data.permit ?? undefined}
      meta={pin.visibility === 'private' ? 'Private' : 'Public'}
      species={data.species} description={data.description} />
  </aside>
}

/**
 * A list item whose row shows the shared hover preview in a portal (so no scroll container clips it).
 * Mouse and keyboard focus only: touch keeps the plain tap behaviour. Hidden on scroll and on leave.
 */
export default function HoverRow({ pin, children }: { pin: HoverRowPin; children: ReactNode }) {
  const [row, setRow] = useState<HTMLLIElement | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [open, setOpen] = useState(false)
  const hide = useCallback(() => { clearTimeout(timer.current); setOpen(false) }, [])
  const schedule = useCallback((ms: number, next: boolean) => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setOpen(next), ms)
  }, [])
  useEffect(() => () => clearTimeout(timer.current), [])
  useEffect(() => {
    document.addEventListener('scroll', hide, true)
    return () => document.removeEventListener('scroll', hide, true)
  }, [hide])
  return <li ref={setRow}
    onPointerEnter={e => { if (e.pointerType !== 'touch') schedule(ENTER_MS, true) }}
    onPointerLeave={e => { if (e.pointerType !== 'touch') schedule(LEAVE_MS, false) }}
    onFocus={e => {
      let visible = true
      try { visible = e.target.matches(':focus-visible') } catch { /* older engines */ }
      if (visible) schedule(ENTER_MS, true)
    }}
    onBlur={() => schedule(LEAVE_MS, false)}
    onPointerDown={hide}>
    {children}
    {open && row && createPortal(<RowCard pin={pin} anchor={row} />, document.body)}
  </li>
}
