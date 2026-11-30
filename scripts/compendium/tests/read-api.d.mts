import type { Sql } from 'postgres'
import type { SupabaseClient } from '@supabase/supabase-js'

export function checkPublicReaders(sql: Sql, clients: SupabaseClient[]): Promise<void>
