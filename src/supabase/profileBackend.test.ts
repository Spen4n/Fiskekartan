import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { createSupabasePinPopupBackend, createSupabasePinsBackend, createSupabaseProfileBackend } from './client'

function client(rpcData: unknown) {
  const rpc = vi.fn(async (_name: string, _args: object) => ({ data: rpcData, error: null as null | { code: string } }))
  const createSignedUrls = vi.fn(async (paths: string[], _expires: number) => ({
    data: paths.map((path) => ({ path, signedUrl: `https://signed/${path}`, error: null })),
    error: null,
  }))
  const list = vi.fn()
  const from = vi.fn(() => ({ createSignedUrls, list }))
  const c = { rpc, storage: { from } } as unknown as SupabaseClient
  return { c, rpc, createSignedUrls, list, from }
}

describe('ProfileBackend', () => {
  it('getPublicProfileByUsername maps username, design and user id', async () => {
    const { c, rpc } = client([{ username: 'Ann', design_data: { a: 1 }, user_id: 'u1' }])
    const r = await createSupabaseProfileBackend(c).getPublicProfileByUsername('ann')
    expect(rpc).toHaveBeenCalledWith('get_public_profile', { p_username: 'ann' })
    expect(r.profile).toEqual({ userId: 'u1', username: 'Ann', design: { a: 1 } })
    const none = await createSupabaseProfileBackend(client([]).c).getPublicProfileByUsername('x')
    expect(none).toEqual({ profile: null, error: null })
  })

  it('getProfileFavoriteTotal reads favorite_total by user id', async () => {
    const { c, rpc } = client([{ favorite_total: 7 }])
    const r = await createSupabaseProfileBackend(c).getProfileFavoriteTotal('u1')
    expect(rpc).toHaveBeenCalledWith('get_profile_favorite_total', { p_user_id: 'u1' })
    expect(r.total).toBe(7)
  })

  it('listProfilePins sends sort and keyset and maps popularity', async () => {
    const { c, rpc } = client([
      { pin_id: 'p1', name: 'N', latitude: 1, longitude: 2, created_at: 'c', published_at: 'pub', popularity: 4 },
    ])
    const backend = createSupabaseProfileBackend(c)
    const r = await backend.listProfilePins('u1', 'published', { limit: 20, afterPublishedAt: 't', afterPinId: 'p0' })
    expect(rpc).toHaveBeenCalledWith('list_profile_pins', {
      p_user_id: 'u1',
      p_sort: 'published',
      p_limit: 20,
      p_after_published_at: 't',
      p_after_pin_id: 'p0',
    })
    expect(r.pins).toEqual([{ id: 'p1', name: 'N', latitude: 1, longitude: 2, createdAt: 'c', publishedAt: 'pub', popularity: 4 }])
    await backend.listProfilePins('u1', 'popular', { limit: 3 })
    expect(rpc).toHaveBeenLastCalledWith('list_profile_pins', {
      p_user_id: 'u1',
      p_sort: 'popular',
      p_limit: 3,
      p_after_published_at: null,
      p_after_pin_id: null,
    })
  })

  it('listProfileImages maps storage_path and signs all paths in ONE call (600 s, no storage.list)', async () => {
    const rows = [
      { image_id: 'i1', pin_id: 'p1', pin_name: 'A', sort_order: 0, storage_path: 'i1/x.webp' },
      { image_id: 'i2', pin_id: 'p1', pin_name: 'A', sort_order: 1, storage_path: 'i2/y.webp' },
    ]
    const { c, rpc, createSignedUrls, list } = client(rows)
    const r = await createSupabaseProfileBackend(c).listProfileImages('u1', { limit: 24, afterPinId: 'p0', afterSortOrder: 2 })
    expect(rpc).toHaveBeenCalledWith('list_profile_images', {
      p_user_id: 'u1',
      p_after_pin_id: 'p0',
      p_after_sort_order: 2,
      p_limit: 24,
    })
    expect(createSignedUrls).toHaveBeenCalledTimes(1)
    expect(createSignedUrls.mock.calls[0]).toEqual([['i1/x.webp', 'i2/y.webp'], 600])
    expect(list).not.toHaveBeenCalled()
    expect(r.images?.map((i) => [i.imageId, i.storagePath, i.url])).toEqual([
      ['i1', 'i1/x.webp', 'https://signed/i1/x.webp'],
      ['i2', 'i2/y.webp', 'https://signed/i2/y.webp'],
    ])
  })

  it('listOwnImages keeps the pin type and reports RPC errors', async () => {
    const { c, rpc } = client([{ image_id: 'i1', pin_id: 'p1', pin_name: 'A', pin_type: 'favorite', sort_order: 0, storage_path: 'i1/x.webp' }])
    const r = await createSupabaseProfileBackend(c).listOwnImages({ limit: 50 })
    expect(rpc).toHaveBeenCalledWith('list_own_images', { p_after_pin_id: null, p_after_sort_order: null, p_limit: 50 })
    expect(r.images?.[0].pinType).toBe('favorite')
    rpc.mockResolvedValueOnce({ data: null, error: { code: '42501' } })
    expect((await createSupabaseProfileBackend(c).listOwnImages({ limit: 50 })).images).toBeNull()
  })

  it('listOwnPins sends the filter and maps the new fields', async () => {
    const { c, rpc } = client([
      {
        pin_id: 'a',
        name: 'a',
        latitude: 1,
        longitude: 2,
        permit_required: 'no',
        visibility: 'public',
        pin_type: 'normal',
        created_at: '2026-01-01T00:00:00Z',
        is_favorite: true,
        original_pin_id: null,
        favorite_count: 5,
        published_at: '2026-01-02T00:00:00Z',
      },
    ])
    const r = await createSupabasePinsBackend(c).listOwnPins({ visibility: 'public', type: 'normal' })
    expect(rpc).toHaveBeenCalledWith('list_own_pins', { p_limit: 500, p_after: null, p_visibility: 'public', p_type: 'normal' })
    expect(r.pins?.[0]).toMatchObject({ isFavorite: true, originalPinId: null, favoriteCount: 5, publishedAt: '2026-01-02T00:00:00Z' })
  })

  it('getPinOwnerInfo maps owner id and favourite count', async () => {
    const { c } = client([
      { pin_id: 'p', owner_username: 'Ann', design_data: {}, is_own: false, owner_id: 'u1', favorite_count: 0, published_at: 't' },
    ])
    const r = await createSupabasePinPopupBackend(c).getPinOwnerInfo('p')
    expect(r.info).toMatchObject({ ownerUsername: 'Ann', ownerId: 'u1', favoriteCount: 0, publishedAt: 't' })
  })
})
