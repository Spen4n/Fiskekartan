import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { CatalogueReader } from './catalogue'
import { pike, sampleProfile } from './catalogue.fixtures.test-support'
import FishIllustration from './FishIllustration'
import { BAND_FILL, NO_FIT, subjectFit } from './subjectPosition'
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
    expect(plain.style.transform).toBe('')
  })
  describe('subjectFit', () => {
    const frame = 4 / 3 // frame height .75 (frame width = 1)
    it('is the identity without bounds or dimensions', () => {
      const art = { url: 'u', width: 300, height: 100 }
      expect(subjectFit(art, frame)).toEqual(NO_FIT)
      expect(subjectFit({ ...art, subject: { x: 0, y: 0.1, w: 1, h: 0.2 }, width: 0 }, frame)).toEqual(NO_FIT)
    })
    it('does not scale a plate that is already as wide as the frame (width-limited: never crops horizontally)', () => {
      // 3:1 plate: contain width = 1, height .333. widthLimit = 1.
      const fit = subjectFit({ url: 'u', width: 300, height: 100, subject: { x: 0, y: 0.4, w: 1, h: 0.2 } }, frame)
      expect(fit.scale).toBe(1)
      expect(fit.shiftPercent).toBeCloseTo(0, 5) // band already centred
    })
    it('scales a tall plate until the band fills the frame (band-limited) and centres the band', () => {
      // 1:2 plate (tall): contain height .75, width .375, band 10% of height. widthLimit 2.667.
      const art = { url: 'u', width: 100, height: 200, subject: { x: 0, y: 0.45, w: 1, h: 0.1 } }
      const fit = subjectFit(art, frame)
      const expected = (BAND_FILL * 0.75) / (0.1 * 0.75)
      expect(expected).toBeGreaterThan(2.667)
      // band-limit (9.2) exceeds the width limit, so the width limit (plate as wide as the frame) wins
      expect(fit.scale).toBeCloseTo(1 / 0.375, 5)
      // a thicker band stops earlier, at the band limit
      const thick = subjectFit({ ...art, subject: { x: 0, y: 0.3, w: 1, h: 0.4 } }, frame)
      expect(thick.scale).toBeCloseTo(BAND_FILL / 0.4, 5)
      expect(thick.scale).toBeLessThan(1 / 0.375)
    })
    it('never makes the scaled plate wider than the frame, for any plate and band', () => {
      for (const [width, height] of [[100, 100], [200, 300], [100, 400], [1600, 900], [300, 100], [900, 1600]])
        for (const aspect of [4 / 3, 3 / 2, 16 / 9])
          for (const h of [0.05, 0.2, 0.6, 1]) {
            const art = { url: 'u', width, height, subject: { x: 0, y: (1 - h) / 2, w: 1, h } }
            const fit = subjectFit(art, aspect)
            const containWidth = Math.min(1, width / height / aspect)
            expect(fit.scale).toBeGreaterThanOrEqual(1)
            expect(containWidth * fit.scale).toBeLessThanOrEqual(1 + 1e-9)
          }
    })
    it('never leaves a gap that was not there: the shift is clamped to the free room', () => {
      // Band at the very top of a tall plate that is scaled up: the image may move only until its top meets the frame.
      const art = { url: 'u', width: 100, height: 200, subject: { x: 0, y: 0, w: 1, h: 0.2 } }
      const fit = subjectFit(art, frame)
      const height = (0.75) * fit.scale
      const room = Math.abs(0.75 - height) / 2
      expect(Math.abs(fit.shiftPercent)).toBeLessThanOrEqual((room / 0.75) * 100 + 1e-9)
      expect(fit.shiftPercent).toBeGreaterThan(0) // image moves down so the top band is nearer the centre
    })
    it('renders the transform on a banded plate that can grow', async () => {
      const tall: CatalogueReader = {
        list: async () => [pike],
        profile: async (id) => {
          const p = sampleProfile(pike)
          return id === pike.species_id
            ? { ...p, artwork: { ...p.artwork, desktop: { ...p.artwork.desktop, width: 100, height: 200 }, subjectBand: [0.3, 0.7] as [number, number] } }
            : null
        },
      }
      render(
        <SpeciesContext.Provider value={fakeSpeciesBackend({ catalogue: tall })}>
          <FishIllustration speciesId={pike.species_id} size="compact" illustrated name="Tall" />
        </SpeciesContext.Provider>
      )
      const img = (await screen.findByAltText('Tall')) as HTMLImageElement
      expect(img.style.transform).toMatch(/scale\(\d/)
    })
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
