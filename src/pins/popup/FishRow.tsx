/**
 * The fish cards of a pin in ONE horizontal row (about three visible). With more than three cards the
 * row is a horizontal scroll container: native swipe on touch, mouse wheel and click-drag on desktop.
 * A drag never opens a card. Presentation only: plain props.
 */
import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import FishCard from '../../species/FishCard'
import type { Species } from '../../supabase/backend'

/** Number of cards that fit without scrolling. */
export const FISH_ROW_VISIBLE = 3
/** Pointer movement (px) after which a press counts as a drag instead of a click. */
export const DRAG_THRESHOLD = 5

export interface FishRowProps {
  species: Species[]
  onOpenSpecies: (speciesId: number) => void
}

export default function FishRow({ species, onOpenSpecies }: FishRowProps) {
  const listRef = useRef<HTMLUListElement>(null)
  const dragRef = useRef<{ startX: number; startScroll: number; moved: boolean } | null>(null)
  const suppressClick = useRef(false)
  const [edges, setEdges] = useState({ start: false, end: false })
  const scrollable = species.length > FISH_ROW_VISIBLE

  const updateEdges = () => {
    const el = listRef.current
    if (!el) return
    const start = el.scrollLeft > 1
    const end = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
    setEdges((previous) => (previous.start === start && previous.end === end ? previous : { start, end }))
  }

  useEffect(() => {
    const el = listRef.current
    if (!el || !scrollable) return
    updateEdges()
    // Mouse wheel scrolls the row sideways while it can still move; otherwise the panel scrolls.
    const onWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return
      const max = el.scrollWidth - el.clientWidth
      const canMove = event.deltaY > 0 ? el.scrollLeft < max - 1 : el.scrollLeft > 1
      if (!canMove) return
      event.preventDefault()
      el.scrollLeft += event.deltaY
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [scrollable, species.length])

  // The popup overlays the map: a swipe or drag on the row must scroll only the row, never reach the map.
  useEffect(() => {
    const el = listRef.current
    if (!el) return
    const keep = (event: Event) => event.stopPropagation()
    const gestures = ['touchstart', 'touchmove', 'pointerdown', 'pointermove'] as const
    for (const name of gestures) el.addEventListener(name, keep, { passive: true })
    return () => {
      for (const name of gestures) el.removeEventListener(name, keep)
    }
  }, [])

  function onMouseDown(event: ReactMouseEvent<HTMLUListElement>) {
    const el = listRef.current
    if (!scrollable || !el || event.button !== 0) return
    dragRef.current = { startX: event.clientX, startScroll: el.scrollLeft, moved: false }
    const onMove = (move: MouseEvent) => {
      const drag = dragRef.current
      if (!drag) return
      const dx = move.clientX - drag.startX
      if (!drag.moved && Math.abs(dx) < DRAG_THRESHOLD) return
      drag.moved = true
      el.scrollLeft = drag.startScroll - dx
    }
    const onUp = () => {
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
      if (dragRef.current?.moved) {
        // The click that follows the release must not open the card under the pointer.
        suppressClick.current = true
        setTimeout(() => {
          suppressClick.current = false
        }, 0)
      }
      dragRef.current = null
    }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
  }

  return (
    <ul
      ref={listRef}
      className={`pin-popup__fish${scrollable ? ' pin-popup__fish--scroll' : ''}`}
      aria-label="Fish species"
      data-scrollable={scrollable ? 'true' : 'false'}
      data-fade-start={edges.start ? 'true' : undefined}
      data-fade-end={scrollable && edges.end ? 'true' : undefined}
      onScroll={updateEdges}
      onMouseDown={onMouseDown}
      onClickCapture={(event) => {
        if (suppressClick.current) {
          event.preventDefault()
          event.stopPropagation()
        }
      }}
    >
      {species.map((s) => (
        <li key={s.id}>
          <FishCard species={s} size="compact" layout="stacked" onSelect={onOpenSpecies} illustrated />
        </li>
      ))}
    </ul>
  )
}
