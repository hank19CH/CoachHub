/** Wording for the admin portal: plain functions, no database. */
import { REPORT_REASONS } from './reportReasons'

export type ReportOutcome = 'kept' | 'removed' | 'suspended'

export const reasonLabel = (reason: string) => REPORT_REASONS.find(r => r.value === reason)?.label ?? reason

/** "Spam or scam (2), Hate speech": each reason once, most common first. */
export function reasonSummary(reasons: string[]): string {
  const counts = new Map<string, number>()
  for (const r of reasons) counts.set(r, (counts.get(r) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1]).map(([r, n]) => reasonLabel(r) + (n > 1 ? ` (${n})` : '')).join(', ')
}

const ACTIONS: Record<string, string> = {
  suspended: 'Suspended',
  unsuspended: 'Lifted the suspension of',
  kept_post: 'Kept a post by',
  kept_comment: 'Kept a comment by',
  kept_profile: 'Took no action on',
  removed_post: 'Removed a post by',
  removed_comment: 'Removed a comment by',
  restored_post: 'Put back a post by',
  restored_comment: 'Put back a comment by',
  plan_free: 'Ended the free plan of',
  plan_coach: 'Gave a free Coach plan to',
  plan_team: 'Gave a free Team plan to',
}
export const actionLabel = (action: string, username: string | null) =>
  `${ACTIONS[action] ?? action} ${username ? `@${username}` : 'a deleted account'}`

/** Suspending doesn't reach Stripe, so running subscriptions need ending by hand. */
export function paymentWarning(p: { pays_for: number; paid_by: number }): string | undefined {
  const n = p.pays_for + p.paid_by
  if (!n) return undefined
  return `${n} running ${n === 1 ? 'subscription' : 'subscriptions'} with this account will keep charging. End ${n === 1 ? 'it' : 'them'} in Stripe too.`
}

const ERRORS: Record<string, string> = {
  NOT_ADMIN: 'Your account is no longer an admin.',
  IS_ADMIN: 'Admins can’t be suspended.',
  ALREADY_REVIEWED: 'This has already been reviewed. Reload to see what’s left.',
  ACCOUNT_GONE: 'That account has been deleted.',
  NOT_REMOVED: 'It’s already back up, or its author has deleted it.',
  PAYS_THROUGH_STRIPE: 'This coach pays through Stripe. Cancel that subscription in Stripe first.',
}
export function adminError(e: unknown): string {
  const text = String((e as { message?: string } | null)?.message ?? e)
  const known = Object.keys(ERRORS).find(k => text.includes(k))
  return known ? ERRORS[known]! : 'That didn’t work. Check your connection and try again.'
}
