/** What an athlete shares with a coach beyond the coach's own sessions. The database enforces it; see 20270112_coach_access.sql. */
import { supabase } from '@/lib/supabase'

export const SHARE_KINDS = ['check_ins', 'personal_bests', 'goals', 'notes'] as const
export type ShareKind = (typeof SHARE_KINDS)[number]
export const SHARE_LABELS: Record<ShareKind, string> = {
  check_ins: 'Daily check-ins', personal_bests: 'All personal bests', goals: 'Events and goals', notes: 'Training notes',
}

/** One ask or one yes. Closed rows stay as the record. */
export interface Share {
  id: string
  athlete_id: string
  coach_id: string
  kind: ShareKind
  status: 'requested' | 'approved' | 'declined' | 'stopped' | 'ended'
  /** The wording the athlete saw when they answered */
  notice: string | null
  requested_at: string | null
  answered_at: string | null
  closed_at: string | null
}

const db = supabase as any
async function call<T = void>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(fn, args)
  if (error) throw error
  return data
}

/** Newest first. An athlete gets their own record, a coach the rows about them. */
export async function fetchShares(filter: Partial<Pick<Share, 'athlete_id' | 'coach_id' | 'status' | 'kind'>>): Promise<Share[]> {
  const { data, error } = await db.from('data_shares').select('*').match(filter)
  if (error) throw error
  const at = (s: Share) => s.closed_at ?? s.answered_at ?? s.requested_at ?? ''
  return (data as Share[]).sort((a, b) => at(b).localeCompare(at(a)))
}

type NoticeKind = ShareKind | 'keep_check_ins' | 'keep_answers' | 'share_answers' | 'keep_documents' | 'share_document' | 'keep_note'
/** The exact wording to show before someone says yes. It is sent back with the answer and kept. */
export async function fetchNotices(): Promise<Record<NoticeKind, string>> {
  const rows = await call<{ kind: string; notice: string }[]>('sharing_notices')
  return Object.fromEntries(rows.map(r => [r.kind, r.notice])) as Record<NoticeKind, string>
}

export const requestAccess = (athleteId: string, kind: ShareKind) =>
  call('request_access', { p_athlete: athleteId, p_kind: kind })

/** When this coach's requests start again, or null if they aren't paused */
export async function fetchPause(athleteId: string, coachId: string): Promise<string | null> {
  const { data, error } = await db.from('request_pauses').select('until').eq('athlete_id', athleteId).eq('coach_id', coachId)
    .gt('until', new Date().toISOString()).maybeSingle()
  if (error) throw error
  return data?.until ?? null
}
export const PAUSE_DAYS = [2, 7, 14] as const
/** 0 ends the pause */
export const pauseRequests = (coachId: string, days: (typeof PAUSE_DAYS)[number] | 0) =>
  call('pause_requests', { p_coach: coachId, p_days: days })

/** false also declines an open request */
export const setSharing = (coachId: string, kind: ShareKind, share: boolean, notice: string) =>
  call('set_sharing', { p_coach: coachId, p_kind: kind, p_share: share, p_notice: notice })

export async function hasAgreedToCheckIns(athleteId: string): Promise<boolean> {
  const { data, error } = await db.from('check_in_consents').select('id').eq('athlete_id', athleteId).is('withdrawn_at', null).maybeSingle()
  if (error) throw error
  return !!data
}
export const agreeToCheckIns = (notice: string) => call('agree_to_check_ins', { p_notice: notice })
/** Deletes every check-in and stops sharing them */
export const stopCheckIns = () => call('stop_check_ins')

export const shareDay = (at: string | null) =>
  at ? new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : ''

/** "Asked 3 Jan 2027, shared 4 Jan 2027, stopped 9 Jan 2027" */
export function describeShare(s: Share): string {
  const declined = s.status === 'declined'
  const steps = [
    s.requested_at && `asked ${shareDay(s.requested_at)}`,
    s.answered_at && `${declined ? 'declined' : 'shared'} ${shareDay(s.answered_at)}`,
    s.closed_at && !declined && `${s.status === 'ended' ? 'coaching ended' : 'stopped'} ${shareDay(s.closed_at)}`,
  ].filter(Boolean).join(', ')
  return steps.charAt(0).toUpperCase() + steps.slice(1)
}
