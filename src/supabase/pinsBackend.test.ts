import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { createSupabasePinImagesBackend, createSupabasePinPopupBackend, createSupabasePinsBackend } from './client'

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

describe('existing pin edit contracts', () => {
  const edit = { editId: 'attempt', expectedUpdatedAt: '2026-11-26T10:15:12.123456Z', visibility: 'private' as const,
    changes: { description: 'Owner text', note: null }, removeImages: ['old'], releaseSlots: [], photoSizes: [123] }

  it('sends one command with the exact version and all image changes', async () => {
    const rpc = vi.fn(async () => ({ data: ['reserved'], error: null }))
    const backend = createSupabasePinPopupBackend({ rpc } as unknown as SupabaseClient)
    expect(await backend.savePinEdit('pin', edit)).toEqual({ imageIds: ['reserved'], error: null })
    expect(rpc).toHaveBeenCalledExactlyOnceWith('save_pin_edit', {
      p_pin_id: 'pin', p_edit_id: 'attempt', p_expected_updated_at: edit.expectedUpdatedAt, p_visibility: 'private',
      p_changes: edit.changes, p_remove_images: ['old'], p_release_slots: [], p_photo_sizes: [123],
    })
  })

  it('treats a missing receipt as unconfirmed instead of a successful edit', async () => {
    const rpc = vi.fn(async () => ({ data: [], error: null }))
    const result = await createSupabasePinPopupBackend({ rpc } as unknown as SupabaseClient).savePinEdit('pin', edit)
    expect(result).toEqual({ imageIds: null, error: { code: 'unconfirmed_edit' } })
  })

  it('keeps unavailable references opaque and preserves pending slots', async () => {
    const rpc = vi.fn(async () => ({ data: [
      { sort_order: 1, slot_state: 'unavailable', image_id: null },
      { sort_order: 4, slot_state: 'reserved', image_id: 'pending' },
    ], error: null }))
    const backend = createSupabasePinPopupBackend({ rpc } as unknown as SupabaseClient)
    expect((await backend.listEditPhotos('copy')).slots).toEqual([
      { sortOrder: 1, state: 'unavailable', imageId: null }, { sortOrder: 4, state: 'reserved', imageId: 'pending' },
    ])
    expect(rpc).toHaveBeenCalledExactlyOnceWith('list_pin_edit_photos', { p_pin_id: 'copy' })
  })

  it('the edit signing request cannot be mistaken for a new reservation by an old Edge Function', async () => {
    const invoke = vi.fn(async () => ({ data: { image_id: 'id', path: 'own/id', sort_order: 2, token: 'ticket' }, error: null }))
    const backend = createSupabasePinImagesBackend({ functions: { invoke } } as unknown as SupabaseClient)
    expect((await backend.requestUpload('pin', 'image/jpeg', 123, 'id')).ticket?.imageId).toBe('id')
    expect(invoke).toHaveBeenCalledExactlyOnceWith('request-upload', { body: { pin_id: 'pin', reserved_image_id: 'id' } })
  })
})
