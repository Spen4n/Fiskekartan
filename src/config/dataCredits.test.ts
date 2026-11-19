import { describe, expect, it } from 'vitest'
import { DATA_CREDITS } from './dataCredits.ts'

describe('data credits', () => {
  it('credits the GBIF Backbone Taxonomy with its DOI and CC BY 4.0', () => {
    expect(DATA_CREDITS).toContainEqual(expect.objectContaining({
      url: 'https://doi.org/10.15468/39omei', licence: 'CC BY 4.0',
    }))
  })
})