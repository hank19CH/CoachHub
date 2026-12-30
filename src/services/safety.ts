import { supabase } from '@/lib/supabase'

// Rules live in migration 20270104_report_and_block.sql: hiding and refusing is
// done by the database, so nothing here needs to filter blocked accounts.

export type ReportTarget = 'post' | 'comment' | 'profile'

export const REPORT_REASONS = [
  { value: 'spam', label: 'Spam or scam' },
  { value: 'harassment', label: 'Bullying or harassment' },
  { value: 'hate', label: 'Hate speech' },
  { value: 'nudity', label: 'Nudity or sexual content' },
  { value: 'violence', label: 'Violence or threats' },
  { value: 'self_harm', label: 'Self-harm or eating disorders' },
  { value: 'impersonation', label: 'Pretending to be someone else' },
  { value: 'other', label: 'Something else' },
] as const

export type ReportReason = (typeof REPORT_REASONS)[number]['value']

/** Reporting the same thing twice keeps the first report. */
export async function submitReport(target: ReportTarget, targetId: string, reason: ReportReason, details = '') {
  const { error } = await (supabase as any).rpc('submit_report', {
    report_target_type: target,
    report_target_id: targetId,
    report_reason: reason,
    report_details: details || null,
  })
  if (error) throw new Error(error.message)
}

export interface BlockedAccount {
  id: string
  username: string
  display_name: string
  avatar_url: string | null
  blocked_at: string
}

export async function blockUser(blockerId: string, blockedId: string) {
  const { error } = await (supabase as any)
    .from('blocks')
    .upsert({ blocker_id: blockerId, blocked_id: blockedId }, { ignoreDuplicates: true })
  if (error) throw new Error(error.message)
}

export async function unblockUser(blockerId: string, blockedId: string) {
  const { error } = await (supabase as any)
    .from('blocks')
    .delete()
    .eq('blocker_id', blockerId)
    .eq('blocked_id', blockedId)
  if (error) throw new Error(error.message)
}

export async function getBlockedAccounts(): Promise<BlockedAccount[]> {
  const { data, error } = await (supabase as any).rpc('get_blocked_accounts')
  if (error) throw new Error(error.message)
  return data ?? []
}
