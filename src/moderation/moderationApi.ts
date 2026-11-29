import type { SupabaseClient } from '@supabase/supabase-js'

export type Category = 'illegal' | 'privacy' | 'inappropriate' | 'spam' | 'misleading' | 'other'
export type CaseStatus = 'new' | 'in_review' | 'dismissed' | 'resolved'
export type Decision = 'review' | 'escalate' | 'dismiss'
export type Removal = 'delete_pin' | 'delete_copies' | 'unlink_image' | 'delete_image'
export type Action = Decision | Removal | 'grant_moderator' | 'revoke_moderator'
export interface Access { role: 'admin' | 'moderator' | null; verified: boolean; counts?: Partial<Record<CaseStatus, { cases: number; reports: number }>> }
export interface CaseRow { id: number; pin_id: string; image_id: string | null; status: CaseStatus; escalated: boolean; opened_at: string; name: string | null; reports: number }
export interface Report { id: number; category: Category; message: string; sent_at: string; guest: boolean }
export interface CaseDetail extends Omit<CaseRow, 'name' | 'reports'> {
  target_stamp: string
  allowed_actions: Removal[]
  version: number
  content: { name: string; creator: string; description: string | null; latitude: number; longitude: number; images: string[] } | null
  reports: Report[]
  history: Pick<CaseRow, 'id' | 'status' | 'opened_at'>[]
  audit: { id: number; at: string; actor: string; action: Action; reason: string; affected: number | null }[]
}
export interface AuditEntry { id: number; at: string; actor: string; action: Action; case_id: number | null; pin_id: string | null; image_id: string | null; subject_id: string | null; reason: string; affected: number | null }
export interface Impact { state: 'public' | 'withdrawn' | 'removed'; token: string; action: Removal; name: string; pin: string; image: string | null; copies: number; references: number; phrase: string | null }
export async function solveTicket(token: string, signal: AbortSignal) {
  if (!globalThis.crypto?.subtle) throw new Error('secure_context_required')
  const encoder = new TextEncoder()
  for (let start = 0; start < 0x7fffffc0; start += 32) {
    signal.throwIfAborted()
    const hashes = await Promise.all(Array.from({ length: 32 }, (_, i) =>
      crypto.subtle.digest('SHA-256', encoder.encode(token + ':' + (start + i)))))
    const match = hashes.findIndex(hash => {
      const bytes = new Uint8Array(hash)
      return bytes[0] === 0 && bytes[1] < 16
    })
    if (match >= 0) return start + match
  }
  throw new Error('invalid_ticket')
}
export function createModerationApi(client: SupabaseClient) {
  async function rpc<T>(name: string, params: Record<string, unknown> = {}, signal?: AbortSignal): Promise<T> {
    const query = client.rpc(name, params)
    const { data, error } = await (signal ? query.abortSignal(signal) : query)
    if (error) throw error
    return data as T
  }
  return {
    status: (signal?: AbortSignal) => rpc<Access>('moderation_status', {}, signal),
    list: (status: CaseStatus | '', before: number | null, signal?: AbortSignal) =>
      rpc<CaseRow[]>('moderation_cases', { p_status: status || null, p_before: before }, signal),
    detail: (id: number, before: number | null, signal?: AbortSignal) => rpc<CaseDetail>('moderation_case', { p_case: id, p_before: before }, signal),
    review: (c: CaseDetail, action: Decision, reason: string) =>
      rpc<void>('moderation_review', { p_case: c.id, p_version: c.version, p_action: action, p_reason: reason }),
    prepare: (c: CaseDetail, action: Removal) => rpc<Impact>('moderation_prepare', {
      p_case: c.id, p_action: action, p_version: c.version, p_stamp: c.target_stamp
    }),
    execute: (id: number, token: string, phrase: string, reason: string) =>
      rpc<void>('moderation_execute', { p_case: id, p_token: token, p_phrase: phrase, p_reason: reason }),
    moderator: (user: string, grant: boolean, reason: string) =>
      rpc<void>('moderation_set_moderator', { p_user: user, p_grant: grant, p_reason: reason }),
    audit: (before: number | null, signal?: AbortSignal) => rpc<AuditEntry[]>('moderation_audit', { p_before: before }, signal),
    async report(pin: string, image: string | null, category: Category, message: string, guest: boolean, signal: AbortSignal) {
      const target = { p_pin: pin, p_image: image }
      const ticket = guest ? await rpc<string>('report_guest_ticket', target, signal) : null
      const nonce = ticket ? await solveTicket(ticket, signal) : null
      signal.throwIfAborted()
      await rpc<void>('submit_content_report', { ...target, p_category: category, p_message: message, p_ticket: ticket, p_nonce: nonce }, signal)
    },
    async factors() {
      const { data, error } = await client.auth.mfa.listFactors()
      if (error) throw error
      return data.totp.map(factor => factor.id)
    },
    async enroll() {
      const { data, error } = await client.auth.mfa.enroll({ factorType: 'totp', issuer: 'Fiskekartan' })
      if (error) throw error
      return { id: data.id, secret: data.totp.secret, qr: data.totp.qr_code }
    },
    async verify(factorId: string, code: string) {
      const { error } = await client.auth.mfa.challengeAndVerify({ factorId, code })
      if (error) throw error
    },
    async cancelEnrollment(factorId: string) {
      const { data, error } = await client.auth.mfa.listFactors()
      if (!error && data.all.some(factor => factor.id === factorId && factor.status === 'unverified'))
        await client.auth.mfa.unenroll({ factorId })
    },
  }
}
export type ModerationApi = ReturnType<typeof createModerationApi>
