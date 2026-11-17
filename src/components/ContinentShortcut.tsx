import { useId, useState } from 'react'
import type { ChangeEvent } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { CONTINENT_PRESETS } from '../config/mapConstants'
import type { ContinentPreset } from '../config/mapConstants'
import './ContinentShortcut.css'

export interface ContinentShortcutProps {
  map: MapLibreMap | null
  presets?: readonly ContinentPreset[]
  /** Called after the camera fly starts, e.g. to pause auto-rotation. */
  onNavigate?: (preset: ContinentPreset) => void
}

const PLACEHOLDER_VALUE = ''

export function ContinentShortcut({
  map,
  presets = CONTINENT_PRESETS,
  onNavigate,
}: ContinentShortcutProps) {
  const id = useId()
  const [value, setValue] = useState(PLACEHOLDER_VALUE)

  function handleChange(event: ChangeEvent<HTMLSelectElement>) {
    const preset = presets[Number(event.target.value)]
    // Reset so the same continent can be chosen again.
    setValue(PLACEHOLDER_VALUE)
    if (!map || !preset) return
    map.flyTo({ center: preset.center, zoom: preset.zoom, speed: 1.2 })
    onNavigate?.(preset)
  }

  return (
    <div className="continent-shortcut">
      <label className="continent-shortcut__label" htmlFor={id}>
        Go to continent
      </label>
      <select
        id={id}
        className="continent-shortcut__select"
        value={value}
        onChange={handleChange}
      >
        <option value={PLACEHOLDER_VALUE} disabled>
          Choose a continent
        </option>
        {presets.map((preset, index) => (
          <option key={preset.label} value={index}>
            {preset.label}
          </option>
        ))}
      </select>
    </div>
  )
}
