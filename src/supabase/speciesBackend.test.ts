import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { createSupabasePinsBackend, createSupabaseSpeciesBackend } from './client'

const row = {
  species_id: 2,
  slug: 'gadda',
  scientific_name: 'Esox lucius',
  name_en: 'Northern pike',
  name_sv: 'Gädda',
}
const mapped = { id: 2, slug: 'gadda', scientificName: 'Esox lucius', nameEn: 'Northern pike', nameSv: 'Gädda' }

describe('species backend search match fields', () => {
  it('maps matched_lang and matched_name when the server sends them', async () => {
    const rpc = vi.fn(async () => ({ data: [{ ...row, matched_lang: 'sv', matched_name: 'Gädda' }], error: null }))
    const backend = createSupabaseSpeciesBackend({ rpc } as unknown as SupabaseClient)
    expect(await backend.searchSpecies('gad')).toEqual({
      species: [{ ...mapped, matchedLang: 'sv', matchedName: 'Gädda' }],
      error: null,
    })
  })
})

describe('species backend (Supabase mapping)', () => {
  it('maps search_species rows to Species with the id as key', async () => {
    const rpc = vi.fn(async () => ({ data: [row], error: null }))
    const backend = createSupabaseSpeciesBackend({ rpc } as unknown as SupabaseClient)
    expect(await backend.searchSpecies('gad')).toEqual({ species: [mapped], error: null })
    expect(rpc).toHaveBeenCalledWith('search_species', { p_query: 'gad' })
  })

  it('lists the species of a pin ordered by sort_order and drops rows RLS hides', async () => {
    const order = vi.fn(async () => ({ data: [{ sort_order: 0, species: row }, { sort_order: 1, species: null }], error: null }))
    const eq = vi.fn(() => ({ order }))
    const select = vi.fn(() => ({ eq }))
    const from = vi.fn(() => ({ select }))
    const backend = createSupabaseSpeciesBackend({ from } as unknown as SupabaseClient)
    expect(await backend.listPinSpecies('pin-1')).toEqual({ species: [mapped], error: null })
    expect(from).toHaveBeenCalledWith('pin_species')
    expect(eq).toHaveBeenCalledWith('pin_id', 'pin-1')
    expect(order).toHaveBeenCalledWith('sort_order', { ascending: true })
  })

  it('create_pin receives the species ids in order as p_species', async () => {
    const rpc = vi.fn(async () => ({ data: 'new-id', error: null }))
    const backend = createSupabasePinsBackend({ rpc } as unknown as SupabaseClient)
    await backend.createPin({
      name: 'x',
      latitude: 1,
      longitude: 2,
      permitRequired: 'no',
      visibility: 'private',
      species: [3, 1, 2],
    })
    expect(rpc).toHaveBeenCalledWith('create_pin', expect.objectContaining({ p_species: [3, 1, 2] }))
  })
})
