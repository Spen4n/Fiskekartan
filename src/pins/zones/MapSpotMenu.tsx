import { useState } from 'react'
import { FAVORITE_PINS, PRIVATE_PINS, PUBLIC_PINS, type MapZone } from './mapZonesApi'

const categories = [[PUBLIC_PINS, 'Public spots'], [PRIVATE_PINS, 'My private spots'], [FAVORITE_PINS, 'My favourites']] as const

/** Adjacent zone representatives can overlap at a screen border. This list gives
 * each one a separate keyboard/touch target without drawing another 3D marker. */
export default function MapSpotMenu({ zones, filter, onFilterChange, onChoose }: {
  zones: MapZone[]
  filter: number
  onFilterChange?: (filter: number) => void
  onChoose(zone: MapZone): void
}) {
  const [open, setOpen] = useState(false)
  return <div className="zone-filters" onKeyDown={e => { if (e.key === 'Escape') setOpen(false) }}>
    <button type="button" className="pin-panel__button" aria-expanded={open} onClick={() => setOpen(!open)}>Map spots</button>
    {open && <div className="zone-menu">
      {onFilterChange && <fieldset>
        <legend>Map filters</legend>
        {categories.map(([bit, label]) => <label key={bit}>
          <input type="checkbox" checked={!!(filter & bit)} onChange={() => onFilterChange(filter ^ bit)} />{label}
        </label>)}
      </fieldset>}
      {zones.length > 0 && <ul aria-label="Spots and areas in this view" className="zone-panel__spots">
        {zones.map(z => <li key={z.zone}>
          <button type="button" className="pin-list__item" onClick={() => { setOpen(false); onChoose(z) }}>
            {z.spot.name}{z.total > 1 && ` · ${z.total} spots`}
          </button>
        </li>)}
      </ul>}
      {!zones.length && <p role="status">No spots shown in this view.</p>}
    </div>}
  </div>
}
