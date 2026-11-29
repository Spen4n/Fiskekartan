import type { SupabaseClient } from '@supabase/supabase-js'
import { expect, it, vi } from 'vitest'
import { createSupabasePinsBackend } from '../supabase/client'
import { createSupabasePinSettingsBackend } from './pinSettingsApi'

function settingsClient(value: unknown, error: unknown = null) {
  const row = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), update: vi.fn().mockReturnThis(),
    abortSignal: vi.fn().mockReturnThis(), single: vi.fn().mockResolvedValue({ data: value, error })
  }
  const client = { from: vi.fn(() => row) }
  return { client, row, api: createSupabasePinSettingsBackend(client as unknown as SupabaseClient) }
}
it('reads the one owner setting through the authenticated client and forwards cancellation', async () => {
  const { api, client, row } = settingsClient({ default_pin_visibility: 'public' })
  const signal = new AbortController().signal
  await expect(api.readDefaultVisibility('angler', signal)).resolves.toBe('public')
  expect(client.from).toHaveBeenCalledWith('user_settings')
  expect(row.select).toHaveBeenCalledWith('default_pin_visibility')
  expect(row.eq).toHaveBeenCalledWith('user_id', 'angler')
  expect(row.abortSignal).toHaveBeenCalledWith(signal)
})
it.each([null, {}, { default_pin_visibility: 'unexpected' }])('rejects an unavailable or invalid saved preference', async data => {
  const { api } = settingsClient(data)
  await expect(api.readDefaultVisibility('angler', new AbortController().signal)).rejects.toThrow('settings_unavailable')
})
it('writes just default_pin_visibility on the specified owner row and requires a returned value', async () => {
  const { api, row, client } = settingsClient({ default_pin_visibility: 'private' })
  await api.saveDefaultVisibility('angler', 'private')
  expect(client.from).toHaveBeenCalledWith('user_settings')
  expect(row.update).toHaveBeenCalledWith({ default_pin_visibility: 'private' })
  expect(row.eq).toHaveBeenCalledWith('user_id', 'angler')
  expect(row.select).toHaveBeenCalledWith('default_pin_visibility')
  expect(row.single).toHaveBeenCalledOnce()
})
it.each([[null, null], [{ default_pin_visibility: 'private' }, null], [null, { code: '42501' }]])('does not confirm a filtered, different or rejected update', async (row, error) => {
  const { api } = settingsClient(row, error)
  await expect(api.saveDefaultVisibility('angler', 'public')).rejects.toThrow('settings_save_unconfirmed')
})
it.each([undefined, 'Club office'])('sends the displayed visibility and the optional permit text in one create RPC', async permitInfo => {
  const rpc = vi.fn().mockResolvedValue({ data: 'pin', error: null })
  const pins = createSupabasePinsBackend({ rpc } as unknown as SupabaseClient)
  await pins.createPin({ name: 'Cove', latitude: 57, longitude: 15, permitRequired: 'unknown', visibility: 'private', permitInfo })
  expect(rpc).toHaveBeenCalledExactlyOnceWith('create_pin', expect.objectContaining({ p_visibility: 'private', p_permit_info: permitInfo ?? null }))
})
