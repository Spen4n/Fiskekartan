import { webcrypto, createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { afterEach, expect, it, vi } from 'vitest'
import { createModerationApi, solveTicket } from './moderationApi'
afterEach(() => vi.unstubAllGlobals())
it('computes the same bounded-work proof as the database and stops an aborted request', async () => {
  vi.stubGlobal('crypto', webcrypto)
  const token = 'f1399abd-8b75-4813-aeee-81cb1b53cf87'
  const nonce = await solveTicket(token, new AbortController().signal)
  expect(createHash('sha256').update(token + ':' + nonce).digest('hex').startsWith('000')).toBe(true)
  await expect(solveTicket(token, AbortSignal.abort())).rejects.toBeTruthy()
})
it('sends member reports without requesting a guest ticket', async () => {
  const rpc = vi.fn(() => ({ abortSignal: vi.fn(async () => ({ data: null, error: null })) }))
  const api = createModerationApi({ rpc } as unknown as SupabaseClient)
  await api.report('pin', 'image', 'spam', 'Description', false, new AbortController().signal)
  expect(rpc).toHaveBeenCalledTimes(1)
  expect(rpc).toHaveBeenCalledWith('submit_content_report', { p_pin: 'pin', p_image: 'image', p_category: 'spam', p_message: 'Description', p_ticket: null, p_nonce: null })
})
it('binds the guest proof to the server-issued ticket, and never submits after a ticket error', async () => {
  vi.stubGlobal('crypto', webcrypto)
  const token = 'f1399abd-8b75-4813-aeee-81cb1b53cf87'
  const rpc = vi.fn((name: string) => ({ abortSignal: async () => ({ data: name === 'report_guest_ticket' ? token : null, error: null }) }))
  const api = createModerationApi({ rpc } as unknown as SupabaseClient)
  await api.report('pin', null, 'illegal', '', true, new AbortController().signal)
  expect(rpc).toHaveBeenNthCalledWith(2, 'submit_content_report', expect.objectContaining({ p_ticket: token, p_nonce: expect.any(Number) }))
  const denied = vi.fn(() => ({ abortSignal: async () => ({ data: null, error: { message: 'quota_exceeded' } }) }))
  await expect(createModerationApi({ rpc: denied } as unknown as SupabaseClient).report('p', null, 'illegal', '', true, new AbortController().signal))
    .rejects.toHaveProperty('message', 'quota_exceeded')
  expect(denied).toHaveBeenCalledTimes(1)
})
