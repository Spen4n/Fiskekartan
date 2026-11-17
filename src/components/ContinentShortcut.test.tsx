import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { ContinentShortcut } from './ContinentShortcut'
import { CONTINENT_PRESETS } from '../config/mapConstants'

function fakeMap() {
  const flyTo = vi.fn()
  return { map: { flyTo } as unknown as MapLibreMap, flyTo }
}

describe('ContinentShortcut', () => {
  it('has an accessible name', () => {
    render(<ContinentShortcut map={null} />)
    expect(screen.getByLabelText('Go to continent').tagName).toBe('SELECT')
  })

  it('lists a disabled placeholder then the seven continents in order', () => {
    render(<ContinentShortcut map={null} />)
    const options = Array.from(screen.getByLabelText('Go to continent').querySelectorAll('option'))
    expect(options.map((o) => o.textContent)).toEqual([
      'Choose a continent',
      'Europe',
      'Asia',
      'Africa',
      'North America',
      'South America',
      'Oceania',
      'Antarctica',
    ])
    expect(options[0].disabled).toBe(true)
  })

  it.each(CONTINENT_PRESETS.map((p) => [p.label, p] as const))(
    'flies to %s',
    async (label, preset) => {
      const { map, flyTo } = fakeMap()
      render(<ContinentShortcut map={map} />)
      await userEvent.selectOptions(screen.getByLabelText('Go to continent'), label)
      expect(flyTo).toHaveBeenCalledTimes(1)
      expect(flyTo).toHaveBeenCalledWith({ center: preset.center, zoom: preset.zoom, speed: 1.2 })
    },
  )

  it('does nothing when map is null', async () => {
    const onNavigate = vi.fn()
    render(<ContinentShortcut map={null} onNavigate={onNavigate} />)
    await userEvent.selectOptions(screen.getByLabelText('Go to continent'), 'Asia')
    expect(onNavigate).not.toHaveBeenCalled()
  })

  it('calls onNavigate with the preset after flyTo', async () => {
    const { map, flyTo } = fakeMap()
    const onNavigate = vi.fn(() => {
      expect(flyTo).toHaveBeenCalled()
    })
    render(<ContinentShortcut map={map} onNavigate={onNavigate} />)
    await userEvent.selectOptions(screen.getByLabelText('Go to continent'), 'Africa')
    expect(onNavigate).toHaveBeenCalledWith(CONTINENT_PRESETS[2])
  })

  it('resets to the placeholder after selection', async () => {
    const { map } = fakeMap()
    render(<ContinentShortcut map={map} />)
    const select = screen.getByLabelText<HTMLSelectElement>('Go to continent')
    await userEvent.selectOptions(select, 'Europe')
    expect(select.value).toBe('')
  })
})
