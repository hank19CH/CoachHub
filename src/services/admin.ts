/**
 * The admin portal's data. Every call is a database function that refuses anyone who isn't in
 * app_admins (migration 20270109_admin_portal.sql), so hiding the screens is only a convenience.
 */
import { supabase } from '@/lib/supabase'
import type { ReportOutcome } from '@/utils/adminText'
import type { UserType } from '@/types/database'
import type { ReportTarget } from '@/services/safety'

export * from '@/utils/adminText'

async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await (supabase as any).rpc(name, args)
  if (error) throw new Error(error.message)
  return data as T
}
export interface Page<T> { total: number; items: T[] }

// ─── Overview ───────────────────────────────────────────────────────
export interface AdminAction { id: string; action: string; user_id: string | null; username: string | null; details: string | null; created_at: string; admin?: string | null }
export interface Overview {
  open_reports: number; errors: number; suspended: number
  coaches: number; athletes: number; followers: number; unfinished: number; coaches_with_athletes: number
  /** In the last 7 days */
  joined: number; took_part: number; posts: number; sessions_done: number
  /** This calendar month */
  ai_cost_usd: number
  recent: AdminAction[]
}
export const getOverview = () => rpc<Overview>('admin_overview')
/** Accounts locked because of the person's age or where they live. Their data stays until the account is deleted. */
export interface LockedAccount { id: string; username: string; display_name: string; since: string }
export const listLocked = () => rpc<LockedAccount[]>('admin_locked_accounts')

// ─── Reports: one entry per reported thing ──────────────────────────
export interface ReportItem {
  target_type: ReportTarget
  target_id: string
  times: number
  first_at: string
  reviewed_at: string | null
  urgent: boolean
  outcome: ReportOutcome | null
  /** As it was when it was reported */
  snapshot: { text?: string | null; media?: string[]; bio?: string | null; avatar_url?: string | null; username: string; display_name: string }
  reports: { reason: string; details: string | null; created_at: string; reporter: string | null }[]
  owner: { id: string; username: string; display_name: string; avatar_url: string | null; suspended: boolean; is_admin: boolean; removed_before: number } | null
  state: 'up' | 'removed' | 'gone'
  text_now: string | null
}
export const REPORTS_PER_PAGE = 20
export const listReports = (open: boolean, offset = 0) =>
  rpc<Page<ReportItem>>('admin_reports', { p_open: open, p_limit: REPORTS_PER_PAGE, p_offset: offset })
export const resolveReport = (r: ReportItem, outcome: ReportOutcome, reason?: string) =>
  rpc<null>('admin_resolve_report', { p_target_type: r.target_type, p_target_id: r.target_id, p_outcome: outcome, p_reason: reason ?? null })
export const restoreContent = (r: ReportItem) =>
  rpc<null>('admin_restore_content', { p_target_type: r.target_type, p_target_id: r.target_id })

// ─── People ─────────────────────────────────────────────────────────
export type PeopleFilter = 'all' | UserType | 'suspended'
export interface PersonRow {
  id: string; username: string; display_name: string; avatar_url: string | null; user_type: UserType
  created_at: string; email: string | null; last_sign_in_at: string | null; suspended: boolean
}
export interface Person extends Omit<PersonRow, 'suspended'> {
  bio: string | null; is_private: boolean; onboarded: boolean; is_admin: boolean
  suspension: { reason: string; created_at: string } | null
  posts: number; sessions_done: number; times_reported: number
  /** Running subscriptions: suspending the account doesn't stop them */
  pays_for: number; paid_by: number
  coach: { tier: FreePlan; status: string; pays_coachhub: boolean; athletes: number; seats: number | null; offers: number; can_take_payments: boolean } | null
  history: AdminAction[]
}
export type FreePlan = 'free' | 'coach' | 'team'
export const PEOPLE_PER_PAGE = 30
export const listPeople = (search: string, filter: PeopleFilter, offset = 0) =>
  rpc<Page<PersonRow>>('admin_people', { p_search: search, p_filter: filter, p_limit: PEOPLE_PER_PAGE, p_offset: offset })
export const getPerson = (id: string) => rpc<Person | null>('admin_person', { p_user_id: id })
export const suspend = (id: string, reason: string) => rpc<null>('admin_suspend', { p_user_id: id, p_reason: reason })
export const unsuspend = (id: string) => rpc<null>('admin_unsuspend', { p_user_id: id })
export const setFreePlan = (id: string, tier: FreePlan) => rpc<null>('admin_set_free_plan', { p_coach_id: id, p_tier: tier })

// ─── Sales ──────────────────────────────────────────────────────────
export interface AdminPayment {
  id: string; amount_cents: number; fee_cents: number; refunded_cents: number; currency: string; paid_at: string
  title: string; kind: string; coach: string; buyer: string
}
export interface Sales extends Page<AdminPayment> {
  totals: { currency: string; gross: number; refunded: number; fee: number; payments: number }[]
  subscriptions: number; behind: number; paying_coaches: number; trial_coaches: number; free_plan_coaches: number
}
export const SALES_PER_PAGE = 30
export const getSales = (since: Date | null, offset = 0) =>
  rpc<Sales>('admin_sales', { p_since: since?.toISOString() ?? null, p_limit: SALES_PER_PAGE, p_offset: offset })

// ─── Errors ─────────────────────────────────────────────────────────
export interface AppErrorRow { id: string; message: string; place: string; path: string; times: number; first_seen: string; last_seen: string }
export const listErrors = () => rpc<AppErrorRow[]>('admin_errors')
export const clearError = (id: string) => rpc<null>('admin_clear_error', { p_id: id })
