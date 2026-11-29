import { useEffect, useRef } from 'react'
import { useFavourites } from './favourites/FavouritesContext'
import { usePinPopup } from './popup/PinPopupContext'
import { useOwnPins } from './OwnPinsContext'
import type { OwnPin } from './api'
import './pins.css'

export interface MyFishingSpotsPanelProps {
  onSelect: (pin: OwnPin) => void
  onClose: () => void
}

/** Lists the signed-in user's own spots (normal spots and private favourite copies). */
export default function MyFishingSpotsPanel({ onSelect, onClose }: MyFishingSpotsPanelProps) {
  const { pins, status, reload } = useOwnPins()
  const { openList } = useFavourites()
  const { openPinPopup } = usePinPopup()
  const panelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    panelRef.current?.focus()
    return () => opener?.focus()
  }, [])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  let body
  if (status === 'loading') {
    body = <p>Loading…</p>
  } else if (status === 'error' && pins.length === 0) {
    body = (
      <>
        <p role="alert">Your fishing spots couldn't be loaded.</p>
        <button type="button" className="pin-panel__button" onClick={reload}>
          Try again
        </button>
      </>
    )
  } else if (pins.length === 0) {
    body = <p>You haven't saved any fishing spots yet.</p>
  } else {
    body = (
      <ul className="pin-list">
        {pins.map((pin) => (
          <li className="pin-list__actions" key={pin.id}>
            <button type="button" className="pin-list__item" title="Show on map" onClick={() => onSelect(pin)}>
              <span className="pin-list__name">{pin.name}</span>
              {pin.pinType === 'favorite' && <span className="pin-list__tag">Copy</span>}
            </button>
            <button type="button" className="pin-panel__button" aria-label={`Open ${pin.name}`}
              onClick={() => { onClose(); openPinPopup(pin.id) }}>
              Open
            </button>
          </li>
        ))}
      </ul>
    )
  }

  return (
    <div
      className="pin-panel pin-panel--list"
      role="dialog"
      aria-labelledby="pin-list-title"
      tabIndex={-1}
      ref={panelRef}
    >
      <div className="pin-list__heading">
        <h2 id="pin-list-title" className="pin-panel__title">My Fishing Spots</h2>
        <button type="button" className="pin-panel__button pin-list__heart" aria-label="My Favourites"
          title="My Favourites" onClick={() => { onClose(); openList() }}>
          <span aria-hidden="true">♡</span>
        </button>
      </div>
      {body}
      <button type="button" className="pin-panel__button pin-panel__close" onClick={onClose}>
        Close
      </button>
    </div>
  )
}
