import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { CatalogueReader } from './catalogue'
import { pike, sampleProfile } from './catalogue.fixtures.test-support'
import FishIllustration from './FishIllustration'
import { subjectPosition } from './subjectPosition'
import { SpeciesContext } from './SpeciesContext'
import { fakeSpeciesBackend } from './testing'

const reader: CatalogueReader = {
  list: async () => [pike],
  profile: async (id) => (id === pike.species_id ? sampleProfile(pike) : null),
}
const mount = (id: number, props = {}) =>
  render(
    <SpeciesContext.Provider value={fakeSpeciesBackend({ catalogue: reader })}>
      <FishIllustration speciesId={id} size="compact" illustrated name="Northern Pike" {...props} />
    </SpeciesContext.Provider>
  )

describe('FishIllustration', () => {
  it('shows the profile image (alt = species name) once available, silhouette while loading', async () => {
    const { container } = mount(pike.species_id)
    expect(container.querySelector('svg')).toBeTruthy()
    const img = await screen.findByAltText('Northern Pike')
    expect(img.getAttribute('src')).toContain('compendium/images/')
    expect(img.getAttribute('loading')).toBe('lazy')
    expect(container.querySelector('svg')).toBeNull()
  })
  it('positions the subject band when bounds exist and falls back to a centred contain otherwise', async () => {
    const withBand: CatalogueReader = {
      list: async () => [pike],
      profile: async (id) => {
        const p = sampleProfile(pike)
        return id === pike.species_id ? { ...p, artwork: { ...p.artwork, subjectBand: [0.1, 0.5] } } : null
      },
    }
    const framed = render(
      <SpeciesContext.Provider value={fakeSpeciesBackend({ catalogue: withBand })}>
        <FishIllustration speciesId={pike.species_id} size="compact" illustrated name="Banded" />
      </SpeciesContext.Provider>
    )
    const img = await framed.findByAltText('Banded')
    expect(img.hasAttribute('data-framed')).toBe(true)
    cleanup()
    mount(pike.species_id)
    const plain = (await screen.findByAltText('Northern Pike')) as HTMLImageElement
    expect(plain.hasAttribute('data-framed')).toBe(false)
    expect(plain.style.objectPosition).toBe('50% 50%')
  })
  it('subjectPosition centres the band in the free space and never leaves 0..100', () => {
    const art = { url: 'u', width: 300, height: 100, subject: { x: 0, y: 0.1, w: 1, h: 0.2 } }
    // frame 4:3 -> height .75, image .333, free .4167; band centre .2 -> top .375-.0667=.3083
    expect(subjectPosition(art, 4 / 3)).toBeCloseTo(74, 0)
    expect(subjectPosition({ ...art, subject: undefined }, 4 / 3)).toBe(50)
    expect(subjectPosition({ ...art, subject: { x: 0, y: 0.9, w: 1, h: 0.1 } }, 4 / 3)).toBeCloseTo(14, 0)
    expect(subjectPosition({ ...art, height: 100, width: 150, subject: { x: 0, y: 0, w: 1, h: 0.1 } }, 4 / 3)).toBeLessThanOrEqual(100)
    expect(subjectPosition({ ...art, height: 900 }, 4 / 3)).toBe(50) // taller than the frame
  })
  it('renders a different illustration per species id', async () => {
    const two: CatalogueReader = {
      list: async () => [pike],
      profile: async (id) => {
        const p = sampleProfile(pike)
        const hex = id === 2 ? 'c' : 'd'
        return { ...p, species_id: id, artwork: { ...p.artwork, desktop: { ...p.artwork.desktop, path: 'compendium/images/' + hex.repeat(64) + '.webp' } } }
      },
    }
    render(
      <SpeciesContext.Provider value={fakeSpeciesBackend({ catalogue: two })}>
        <FishIllustration speciesId={2} size="compact" illustrated name="One" />
        <FishIllustration speciesId={3} size="compact" illustrated name="Two" />
      </SpeciesContext.Provider>
    )
    const a = (await screen.findByAltText('One')).getAttribute('src')
    const b = (await screen.findByAltText('Two')).getAttribute('src')
    expect(a).toContain('c'.repeat(64))
    expect(b).toContain('d'.repeat(64))
  })
  it('keeps the silhouette when no profile exists, and without illustrated', async () => {
    const { container } = mount(404)
    await new Promise((r) => setTimeout(r, 10))
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('svg')).toBeTruthy()
    const plain = mount(pike.species_id, { illustrated: false })
    await waitFor(() => expect(plain.container.querySelector('svg')).toBeTruthy())
    expect(plain.container.querySelector('img')).toBeNull()
  })
})
