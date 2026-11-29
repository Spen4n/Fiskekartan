import type { SupabaseClient } from '@supabase/supabase-js'
import { expect, it, vi } from 'vitest'
import { FLOTET_V1 } from '../../pin-design/defaults'
import { createFavouritesBackend, FAVOURITES_PAGE } from './favouritesApi'

it('uses the authenticated RPCs and the saved row id for removal', async () => {
  const rpc = vi.fn().mockResolvedValueOnce({ data: null }).mockResolvedValueOnce({ data: 'copy' })
    .mockResolvedValueOnce({}).mockResolvedValueOnce({})
  const backend = createFavouritesBackend({ rpc } as unknown as SupabaseClient)
  expect(await backend.savedId('original')).toBeNull()
  expect(await backend.saveCopy('original')).toBe('copy')
  await backend.setOwned('copy', false)
  await backend.setOwned('mine', true)
  expect(rpc.mock.calls).toEqual([
    ['get_my_favorite', { p_pin_id: 'original' }], ['favorite_pin', { p_original_id: 'original' }],
    ['set_owned_favorite', { p_pin_id: 'copy', p_saved: false }], ['set_owned_favorite', { p_pin_id: 'mine', p_saved: true }],
  ])
})
it('paginates without skipping the lookahead row and passes through saved designs and cancellation', async () => {
  const rows = Array.from({ length: FAVOURITES_PAGE + 1 }, (_, i) => ({ pin_id: String(i), name: 'Bay '+i,
    pin_type: 'favorite', visibility: 'private', latitude: 56, longitude: 16, design_data: FLOTET_V1 }))
  const abortSignal = vi.fn().mockResolvedValueOnce({data: rows}).mockResolvedValueOnce({data: rows.slice(-1)})
  const rpc = vi.fn(() => ({ abortSignal }))
  const backend = createFavouritesBackend({ rpc } as unknown as SupabaseClient)
  const signal = new AbortController().signal
  const first = await backend.list(null, signal)
  expect(first.spots).toHaveLength(FAVOURITES_PAGE)
  expect(first.spots[0].design).toEqual(FLOTET_V1)
  expect(first.next).toBe(String(FAVOURITES_PAGE-1))
  const last = await backend.list(first.next, signal)
  expect(last.spots.map(s => s.id)).toEqual([String(FAVOURITES_PAGE)])
  expect(last.next).toBeNull()
  expect(rpc).toHaveBeenLastCalledWith('list_my_favorites',{p_after: first.next,p_limit:FAVOURITES_PAGE+1})
  expect(abortSignal).toHaveBeenLastCalledWith(signal)
})
it('propagates server denials and rejects a missing receipt or an invalid stored design', async () => {
  const denied = {code:'42501'}
  const rpc = vi.fn().mockResolvedValueOnce({error:denied}).mockResolvedValueOnce({data:null})
    .mockReturnValueOnce({abortSignal:async()=>({data:[{pin_id:'copy',design_data:{}}]})})
  const backend = createFavouritesBackend({rpc} as unknown as SupabaseClient)
  await expect(backend.setOwned('foreign',false)).rejects.toBe(denied)
  await expect(backend.saveCopy('spot')).rejects.toThrow('Missing')
  await expect(backend.list(null,new AbortController().signal)).rejects.toThrow('design')
})
