import { useCallback, useEffect, useRef, useState } from 'react'
import { AuthPanel, useAuth } from '../auth'
import { useMapContext } from '../components/MapContext'
import { PROJECTION_TRANSITION_END } from '../config/mapConstants'
import CreatePinForm from './forms/CreatePinForm'
import { useFlatMapMode } from './layer/flatMapMode'
import MyFishingSpotsPanel from './MyFishingSpotsPanel'
import type { OwnPin } from './api'
import { usePlacementState } from './placement/PlacementStateContext'
import { usePinPlacement } from './placement/usePinPlacement'
import './pins.css'

export const ZOOM_HINT = 'Zoom in to place a fishing spot'
export const SIGN_IN_HINT = 'Sign in to add a fishing spot'
export const PLACEMENT_HINT = 'Tap the map to place your fishing spot'

/** Zoom used when flying to one of the user's own spots (above PROJECTION_TRANSITION_END). */
export const SPOT_ZOOM = PROJECTION_TRANSITION_END + 5

const MENU_WIDTH = 220
const MENU_HEIGHT = 64

/**
 * Pin placement and the own-spots list, shown in Map_View only. Attached through MapContext as a
 * child of MapLibreContainer; it does not change the container.
 */
export default function PinTools() {
  const { map, mapView } = useMapContext()
  const auth = useAuth()
  const flat = useFlatMapMode(map)
  const placement = usePinPlacement(map, flat)
  const [authOpen, setAuthOpen] = useState(false)
  const [signInPrompt, setSignInPrompt] = useState(false)
  const [listOpen, setListOpen] = useState(false)
  const closeAuth = useCallback(() => setAuthOpen(false), [])
  const closePrompt = useCallback(() => setSignInPrompt(false), [])
  const closeList = useCallback(() => setListOpen(false), [])
  const menuItemRef = useRef<HTMLButtonElement>(null)
  const { menu, closeMenu } = placement

  // Share placement mode with PinLayer (no click on a pin during placement).
  const { setPlacing } = usePlacementState()
  const placingNow = placement.placing
  useEffect(() => {
    setPlacing(placingNow)
    return () => setPlacing(false)
  }, [placingNow, setPlacing])

  const signedIn = auth.status === 'signed-in'

  // Signing out or leaving Map_View closes user-specific UI, so it cannot reappear for another user.
  if ((!signedIn || !mapView) && (listOpen || placement.draft)) {
    setListOpen(false)
    placement.closeDraft()
  }

  // Context menu: focus the item on open, close on a press outside it.
  useEffect(() => {
    if (!menu) return
    menuItemRef.current?.focus()
    function onPointerDown(event: PointerEvent) {
      if (event.target instanceof Element && event.target.closest('.pin-menu')) return
      closeMenu()
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => document.removeEventListener('pointerdown', onPointerDown, true)
  }, [menu, closeMenu])

  if (!mapView) return null

  function onPlaceButton() {
    if (!flat) return
    if (!signedIn) {
      setSignInPrompt(true)
      return
    }
    if (placement.placing) placement.cancelPlacing()
    else placement.startPlacing()
  }

  function onMenuItem() {
    if (!flat) return
    if (!signedIn) {
      placement.closeMenu()
      setSignInPrompt(true)
      return
    }
    placement.openFormAtMenu()
  }

  function onSelectSpot(pin: OwnPin) {
    if (map) {
      map.flyTo({
        center: [pin.longitude, pin.latitude],
        zoom: Math.max(map.getZoom(), SPOT_ZOOM),
      })
    }
    setListOpen(false)
  }

  const menuLabel = !signedIn ? SIGN_IN_HINT : 'Add Fishing Spot'
  const menuStyle = menu
    ? {
        left: Math.max(4, Math.min(menu.x, window.innerWidth - MENU_WIDTH - 4)),
        top: Math.max(4, Math.min(menu.y, window.innerHeight - MENU_HEIGHT - 4)),
      }
    : undefined

  return (
    <>
      <div className="pin-tools">
        {!flat && (
          <p id="pin-tools-hint" className="pin-tools__hint">
            {ZOOM_HINT}
          </p>
        )}
        {signedIn && (
          <button
            type="button"
            className="pin-tools__button pin-tools__button--text"
            onClick={() => setListOpen((open) => !open)}
            aria-expanded={listOpen}
          >
            My Fishing Spots
          </button>
        )}
        <button
          type="button"
          className="pin-tools__button pin-tools__button--add"
          aria-label="Place a fishing spot"
          aria-pressed={placement.placing}
          aria-disabled={!flat}
          aria-describedby={!flat ? 'pin-tools-hint' : undefined}
          onClick={onPlaceButton}
        >
          <span aria-hidden="true">+</span>
        </button>
      </div>

      {placement.placing && (
        <div className="pin-banner" role="status">
          <span>{PLACEMENT_HINT}</span>
          <button type="button" className="pin-panel__button" onClick={placement.cancelPlacing}>
            Cancel
          </button>
        </div>
      )}

      {menu && (
        <div className="pin-menu" role="menu" style={menuStyle}>
          <button
            type="button"
            role="menuitem"
            ref={menuItemRef}
            className="pin-menu__item"
            aria-disabled={!flat}
            aria-describedby={!flat ? 'pin-menu-hint' : undefined}
            onClick={onMenuItem}
          >
            {menuLabel}
          </button>
          {!flat && (
            <p id="pin-menu-hint" className="pin-menu__hint">
              {ZOOM_HINT}
            </p>
          )}
        </div>
      )}

      {signInPrompt && !signedIn && (
        <div className="pin-panel" role="dialog" aria-labelledby="pin-signin-title">
          <h2 id="pin-signin-title" className="pin-panel__title">
            {SIGN_IN_HINT}
          </h2>
          <div className="pin-form__actions">
            <button
              type="button"
              className="pin-panel__button"
              onClick={() => {
                setSignInPrompt(false)
                setAuthOpen(true)
              }}
            >
              Sign in
            </button>
            <button type="button" className="pin-panel__button" onClick={closePrompt}>
              Not now
            </button>
          </div>
        </div>
      )}

      {authOpen && <AuthPanel onClose={closeAuth} />}

      {placement.draft && signedIn && (
        <CreatePinForm
          latitude={placement.draft.latitude}
          longitude={placement.draft.longitude}
          onClose={placement.closeDraft}
        />
      )}

      {listOpen && signedIn && <MyFishingSpotsPanel onSelect={onSelectSpot} onClose={closeList} />}
    </>
  )
}
