import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { createSupabasePinImagesBackend, createSupabasePinsBackend } from './client'

const row = (id: string, createdAt: string, visibility: 'private' | 'public') => ({
  pin_id: id,
  name: id,
  latitude: 1,
  longitude: 2,
  permit_required: 'no',
  visibility,
  pin_type: 'normal',
  created_at: createdAt,
})

describe('createSupabasePinsBackend.listOwnPins', () => {
  it('uses the list_own_pins RPC, keeps public pins and sorts newest first', async () => {
    const rpc = vi.fn(async () => ({
      data: [row('a', '2026-01-01T00:00:00Z', 'private'), row('b', '2026-02-01T00:00:00Z', 'public')],
      error: null,
    }))
    const from = vi.fn()
    const backend = createSupabasePinsBackend({ rpc, from } as unknown as SupabaseClient)
    const result = await backend.listOwnPins()
    expect(rpc).toHaveBeenCalledWith('list_own_pins', { p_limit: 500, p_after: null, p_visibility: 'all', p_type: 'all' })
    expect(from).not.toHaveBeenCalled()
    expect(result.pins?.map((p) => [p.id, p.visibility])).toEqual([
      ['b', 'public'],
      ['a', 'private'],
    ])
  })

  it('reports an RPC error without pins', async () => {
    const rpc = vi.fn(async () => ({ data: null, error: { code: '42501', message: 'x' } }))
    const result = await createSupabasePinsBackend({ rpc } as unknown as SupabaseClient).listOwnPins()
    expect(result).toEqual({ pins: null, error: { code: '42501', message: 'x' } })
  })

  it('setPinVisibility calls set_pin_visibility', async () => {
    const rpc = vi.fn(async () => ({ data: null, error: null }))
    const result = await createSupabasePinsBackend({ rpc } as unknown as SupabaseClient).setPinVisibility('p', 'public')
    expect(rpc).toHaveBeenCalledWith('set_pin_visibility', { p_pin_id: 'p', p_visibility: 'public' })
    expect(result.error).toBeNull()
  })
})

describe('createSupabasePinImagesBackend.getImageUrls', () => {
  it('lists each image folder, then signs all paths in ONE call with 600 seconds', async () => {
    const list = vi.fn(async () => ({ data: [{ name: '11111111-1111-1111-1111-111111111111.webp' }], error: null }))
    const createSignedUrls = vi.fn(async (paths: string[], _expiresIn: number) => ({
      data: paths.map((path) => ({ path, signedUrl: `https://signed/${path}`, error: null })),
      error: null,
    }))
    const client = { storage: { from: vi.fn(() => ({ list, createSignedUrls })) } } as unknown as SupabaseClient
    const result = await createSupabasePinImagesBackend(client).getImageUrls(['i1', 'i2'])
    expect(createSignedUrls).toHaveBeenCalledTimes(1)
    expect(createSignedUrls.mock.calls[0][1]).toBe(600)
    expect(Object.keys(result.urls ?? {}).sort()).toEqual(['i1', 'i2'])
  })

  it('omits images the caller cannot read (empty folder listing)', async () => {
    const list = vi.fn(async () => ({ data: [], error: null }))
    const createSignedUrls = vi.fn()
    const client = { storage: { from: vi.fn(() => ({ list, createSignedUrls })) } } as unknown as SupabaseClient
    const result = await createSupabasePinImagesBackend(client).getImageUrls(['i1'])
    expect(result).toEqual({ urls: {}, error: null })
    expect(createSignedUrls).not.toHaveBeenCalled()
  })
})
