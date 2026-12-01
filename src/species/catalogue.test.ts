import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { catalogueImage, commonName, createCatalogueReader, filterCatalogue } from './catalogue'
import { char, cod, entries, pike, sampleProfile } from './catalogue.fixtures.test-support'

const signal = new AbortController().signal
function rpcReturning(...responses: { data: unknown; error?: unknown }[]) {
  const abortSignal = vi.fn(async () => responses.shift())
  const rpc = vi.fn(() => ({ abortSignal }))
  return { reader: createCatalogueReader({ rpc } as unknown as SupabaseClient), rpc, abortSignal }
}
describe('B1 publication client', () => {
  it('reads past a server row cap without skipping or duplicating species', async () => {
    const { reader, rpc, abortSignal } = rpcReturning({ data: [pike] }, { data: [char, cod] }, { data: [] })
    expect(await reader.list(signal)).toEqual(entries)
    expect(rpc.mock.calls).toEqual(
      [0, 2, 22].map((n) => ['list_compendium_species', { p_after: n, p_limit: 100 }])
    )
    expect(abortSignal).toHaveBeenCalledWith(signal)
  })
  it('rejects an invalid cursor and never shows a partial index on server error', async () => {
    await expect(rpcReturning({ data: [pike, pike] }).reader.list(signal)).rejects.toThrow()
    await expect(
      rpcReturning({ data: [pike] }, { data: null, error: {} }).reader.list(signal)
    ).rejects.toThrow()
  })
  it('aborts before a request when the reader has closed', async () => {
    const { reader, rpc } = rpcReturning()
    await expect(reader.list(AbortSignal.abort())).rejects.toBeTruthy()
    expect(rpc).not.toHaveBeenCalled()
  })
  it('uses the published profile RPC only, distinguishes absence and errors, and checks the returned identity', async () => {
    const { reader, rpc } = rpcReturning(
      { data: sampleProfile(char) },
      { data: null },
      { data: sampleProfile(pike) },
      { data: null, error: {} }
    )
    expect(await reader.profile(6, signal)).toEqual(sampleProfile(char))
    expect(rpc).toHaveBeenCalledWith('get_compendium_profile', { p_species_id: 6 })
    expect(await reader.profile(9, signal)).toBeNull()
    await expect(reader.profile(6, signal)).rejects.toThrow()
    await expect(reader.profile(6, signal)).rejects.toThrow()
  })
  it('accepts only B1 digest paths for artwork', () => {
    const path = sampleProfile(char).artwork.desktop.path
    expect(catalogueImage(path)).toBe('/' + path)
    for (const bad of [
      '/compendium/species/test.json',
      'https://example.test/plate',
      '../' + path,
      path + '?foo',
    ])
      expect(catalogueImage(bad)).toBeUndefined()
  })
})
describe('catalogue search and classification', () => {
  it.each([
    ['GÄDDA', true],
    ['ga\u0308dda', true],
    ['Hech', true],
    ['LUCIUS', true],
    ['_100%', true],
    ['gadda', false],
    ['%zz', false],
  ])('matches %s literally across all registered names', (query, found) => {
    expect(filterCatalogue(entries, 'en', String(query), 'global', 'both')).toEqual(found ? [pike] : [])
  })
  it('combines region, water and text; both includes all waters, including single-water species', () => {
    expect(filterCatalogue(entries, 'en', '', 'global', 'both')).toEqual([char, cod, pike])
    expect(filterCatalogue(entries, 'en', '', 'europe', 'saltwater')).toEqual([char, cod])
    expect(filterCatalogue(entries, 'en', '', 'asia', 'freshwater')).toEqual([pike])
    expect(filterCatalogue(entries, 'en', 'char', 'asia', 'freshwater')).toEqual([])
  })
  it('uses the selected language with English fallback and deterministic ties, beyond ten results', () => {
    expect(commonName(cod, 'sv')).toBe('Atlantic Cod')
    expect(filterCatalogue(entries, 'sv', '', 'global', 'both')).toEqual([cod, pike, char])
    const many = Array.from({ length: 16 }, (_, i) => ({ ...pike, species_id: 20 - i }))
    expect(filterCatalogue(many, 'en', 'Pike', 'global', 'both').map((e) => e.species_id)).toEqual(
      many.map((e) => e.species_id).reverse()
    )
    expect(many[0].species_id).toBe(20)
  })
})
