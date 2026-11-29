import { useCallback, useEffect, useRef, useState } from 'react'
import { AuthPanel, useAuth } from '../auth'
import { useMapContext } from '../components/MapContext'
import { flyToSpot, SPOT_ZOOM } from '../map/MapNavigationContext'
import CreatePinForm from './forms/CreatePinForm'
import { formatPosition } from './forms/validation'
import DraftPinMarker from './placement/DraftPinMarker'
import { locationMessages } from './placement/deviceLocation'
import { useFlatMapMode } from './layer/flatMapMode'
import MyFishingSpotsPanel from './MyFishingSpotsPanel'
import type { OwnPin } from './api'
import { usePlacementState } from './placement/PlacementStateContext'
import { usePinPlacement } from './placement/usePinPlacement'
import './pins.css'

export const ZOOM_HINT = 'Zoom in to place a fishing spot'
export const SIGN_IN_HINT = 'Sign in to add a fishing spot'
export const PLACEMENT_HINT = 'Tap the map to place your fishing spot'

export { SPOT_ZOOM }

const MENU_WIDTH = 220
const MENU_HEIGHT = 64

/**
 * Pin placement and the own-spots list, shown in Map_View only. Attached through MapContext as a
 * child of MapLibreContainer; it does not change the container.
 */
export default function PinTools() {
  const { map, mapView } = useMapContext()
  const { userId } = useAuth()
  const [session, setSession] = useState({ userId, key: 0 })
  if (session.userId !== userId) {
    // Discard an owner's draft, pending reading and panels when they leave. A context
    // menu opened before the initial session resolves can stay open for that user.
    setSession({ userId, key: session.userId === null ? session.key : session.key + 1 })
  }
  return mapView && map ? <MapPinTools key={session.key} /> : null
}

function MapPinTools() {
  const { map } = useMapContext()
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

  const { draft, reviewing, locationStatus } = placement
  const locating = locationStatus === 'pending'
  const locationError = locationStatus !== 'idle' && locationStatus !== 'pending' ? locationMessages[locationStatus] : null
  const continueRef = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (reviewing) continueRef.current?.focus() }, [reviewing])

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
    if (map) flyToSpot(map, pin.latitude, pin.longitude)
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
          aria-disabled={!flat || Boolean(draft && !reviewing)}
          aria-describedby={!flat ? 'pin-tools-hint' : undefined}
          onClick={onPlaceButton}
        >
          <span aria-hidden="true">+</span>
        </button>
      </div>

      {placement.placing && (
        <div className={reviewing ? 'pin-banner pin-banner--review' : 'pin-banner'} role="status">
          <div className="pin-banner__text">
            {reviewing && draft ? <>
              <strong>Draft position</strong> {formatPosition(draft.latitude, draft.longitude)}
              {draft.accuracy !== undefined && <span>{draft.accuracy === null ? 'Device accuracy is unknown.'
                : `Estimated device accuracy: about ${Math.ceil(draft.accuracy).toLocaleString()} m.`}</span>}
              <span>Drag the pin or tap the map to adjust it.</span>
            </> : <><span>{PLACEMENT_HINT}</span><span>Use your device’s location once to position this new spot.</span></>}
            {locating && <span>Finding your location… You can still tap the map.</span>}
            {locationError && <span>{locationError}</span>}
          </div>
          <div className="pin-banner__actions">
            {reviewing && <button type="button" className="pin-panel__button" ref={continueRef}
              onClick={placement.confirmPosition}>Continue to details</button>}
            <button type="button" className="pin-panel__button" onClick={placement.locate}
              disabled={locating || locationStatus === 'denied'}>Use My Location</button>
            <button type="button" className="pin-panel__button" onClick={placement.cancelPlacing}>
              {reviewing ? 'Cancel creation' : 'Cancel'}
            </button>
          </div>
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

      {map && reviewing && draft && <DraftPinMarker map={map} position={draft}
        onDragStart={placement.beginMarkerDrag} onPosition={placement.chooseOnMap} />}

      {draft && signedIn && (
        <CreatePinForm
          latitude={draft.latitude}
          longitude={draft.longitude}
          reviewingPosition={reviewing}
          onAdjustPosition={flat ? placement.adjustPosition : undefined}
          onClose={placement.closeDraft}
        />
      )}

      {listOpen && signedIn && <MyFishingSpotsPanel onSelect={onSelectSpot} onClose={closeList} />}
    </>
  )
}
