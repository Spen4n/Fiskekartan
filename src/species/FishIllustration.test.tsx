import { render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { CatalogueReader } from './catalogue'
import { pike, sampleProfile } from './catalogue.fixtures.test-support'
import FishIllustration from './FishIllustration'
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
