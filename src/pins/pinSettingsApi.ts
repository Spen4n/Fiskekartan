import type { SupabaseClient } from '@supabase/supabase-js'
import type { PinSettingsBackend } from '../supabase/backend.ts'

export function createSupabasePinSettingsBackend(client: SupabaseClient): PinSettingsBackend {
  return {
    async readDefaultVisibility(userId, signal) {
      const { data, error } = await client.from('user_settings').select('default_pin_visibility')
        .eq('user_id', userId).abortSignal(signal).single()
      const value = data?.default_pin_visibility
      if (error || (value !== 'private' && value !== 'public')) throw new Error('settings_unavailable')
      return value
    },
    async saveDefaultVisibility(userId, visibility) {
      // RLS can also filter out an UPDATE without an error. Require the updated owner row.
      const { data, error } = await client.from('user_settings').update({ default_pin_visibility: visibility })
        .eq('user_id', userId).select('default_pin_visibility').single()
      if (error || data?.default_pin_visibility !== visibility) throw new Error('settings_save_unconfirmed')
    },
  }
}
