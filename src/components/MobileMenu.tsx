import { useEffect, useId, useRef, useState } from 'react'
import { useIsMobile } from '../hooks/useIsMobile'
import { ContinentShortcut } from './ContinentShortcut'
import MainMenuItems, { type MainMenuItemId } from './MainMenuItems'
import { useMapContext } from './MapContext'
import MenuPlaceholders from './MenuPlaceholders'
import WaveBorder from './ornaments/WaveBorder'
import './MobileMenu.css'

export interface MobileMenuProps {
  /** Main_Menu content (false) or the smaller Map_View menu (true). */
  mapView: boolean
  onSelect?: (item: MainMenuItemId) => void
}

/**
 * Hamburger navigation for viewports narrower than 768 px (Req 9 AC-5 to AC-7).
 * Renders nothing on wider viewports, where the Sidebar is used instead.
 */
export default function MobileMenu({ mapView, onSelect }: MobileMenuProps) {
  const isMobile = useIsMobile()
  const { map } = useMapContext()
  const [open, setOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const panelId = useId()

  useEffect(() => {
    if (!open) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      setOpen(false)
      buttonRef.current?.focus()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open])

  if (!isMobile) return null

  function handleSelect(item: MainMenuItemId) {
    // Give the button focus first so a panel opened by the item hands focus back to it.
    buttonRef.current?.focus()
    setOpen(false)
    onSelect?.(item)
  }

  return (
    <>
      <aside id={panelId} className="mobile-menu__panel" hidden={!open}>
        {open && (
          <>
            <WaveBorder className="mobile-menu__wave" />
            <nav aria-label="Main menu" className="mobile-menu__nav">
              <MainMenuItems onSelect={handleSelect} exclude={mapView ? ['world-map'] : []} />
              {!mapView && <ContinentShortcut map={map} onNavigate={() => setOpen(false)} />}
            </nav>
            {!mapView && <MenuPlaceholders inline />}
          </>
        )}
      </aside>
      {/* After the panel in the DOM, so the button stays on top of it. */}
      <button
        ref={buttonRef}
        type="button"
        className="mobile-menu__button"
        aria-label="Open navigation menu"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((current) => !current)}
      >
        <span className="mobile-menu__bars" aria-hidden="true" />
      </button>
    </>
  )
}
