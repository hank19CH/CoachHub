import { supabase } from '@/lib/supabase'
import { addDays, isoDate, parseIsoDate } from '@/utils/dates'
import { fetchCoachAthletes } from '@/services/athletes'
import { readinessService } from '@/services/readiness'
import { fetchShares } from '@/services/sharing'
import { listApplications, listOpenSales } from '@/services/store'
import type { AthleteSignals, LoggedSession } from '@/utils/progress'

export interface PersonalBest {
  id: string
  exercise_name: string
  pb_type: 'weight' | 'reps' | 'time' | 'distance'
  value: number
  achieved_at: string
  source: 'logged' | 'self_reported'
}

const PAGE = 1000
/** Supabase answers 1,000 rows at most; the totals need them all. `query` must be ordered. */
async function allRows<T>(query: () => any): Promise<T[]> {
  const rows: T[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await query().range(from, from + PAGE - 1)
    if (error) throw error
    rows.push(...data)
    if (data.length < PAGE) return rows
  }
}

/** A year of finished sessions with what was logged. A coach gets the ones they assigned. */
export function fetchLoggedSessions(athleteId: string): Promise<LoggedSession[]> {
  return allRows<LoggedSession>(() => supabase
    .from('workout_completions')
    .select('completed_at, exercise_results(set_results, exercise:exercises(name, sets, reps, distance_meters, weight_kg, duration_seconds))')
    .eq('athlete_id', athleteId)
    .gte('completed_at', parseIsoDate(addDays(isoDate(new Date()), -365)).toISOString())
    .order('completed_at').order('id'))
}

export function fetchPersonalBests(athleteId: string): Promise<PersonalBest[]> {
  return allRows<PersonalBest>(() => supabase
    .from('personal_bests')
    .select('id, exercise_name, pb_type, value, achieved_at, source')
    .eq('athlete_id', athleteId)
    .order('achieved_at', { ascending: false }).order('id'))
}

export interface CoachOverview {
  athletes: { id: string; name: string; avatar_url: string | null; signals: AthleteSignals }[]
  today: { done: number; planned: number }
  checkedIn: number
  /** Athletes who share their check-ins with this coach */
  sharingCheckIns: number
  applications: number
  servicesToDeliver: number
}

/** Everything the coach's dashboard opens with, for their active athletes. */
export async function fetchCoachOverview(coachId: string): Promise<CoachOverview> {
  const today = isoDate(new Date())
  const [links, checkIns, assignments, unanswered, applications, sales, sharing] = await Promise.all([
    fetchCoachAthletes(coachId),
    readinessService.getCoachAthletesReadiness(coachId),
    allRows<{ athlete_id: string; assigned_date: string; status: string }>(() => supabase
      .from('workout_assignments').select('athlete_id, assigned_date, status')
      .eq('coach_id', coachId)
      .gte('assigned_date', addDays(today, -7)).lte('assigned_date', addDays(today, 7))
      .order('assigned_date').order('id')),
    allRows<{ athlete_id: string }>(() => supabase
      .from('workout_completions').select('athlete_id, assignment:workout_assignments!inner(coach_id)')
      .eq('assignment.coach_id', coachId)
      .is('coach_feedback', null)
      .gte('completed_at', parseIsoDate(addDays(today, -14)).toISOString())
      .order('completed_at').order('id')),
    listApplications(coachId),
    listOpenSales(coachId),
    fetchShares({ coach_id: coachId, kind: 'check_ins', status: 'approved' }),
  ])

  const count = (rows: { athlete_id: string }[], id: string) => rows.filter(r => r.athlete_id === id).length
  const missed = assignments.filter(a => a.status === 'pending' && a.assigned_date < today)
  const planned = new Set(assignments.filter(a => a.status === 'pending' && a.assigned_date >= today).map(a => a.athlete_id))
  const readiness = new Map(checkIns.map(c => [c.athlete_id, c.subjective_score]))

  const athletes = links.filter(l => l.athlete).map(l => ({
    id: l.athlete_id,
    name: l.athlete.display_name,
    avatar_url: l.athlete.avatar_url,
    signals: {
      readiness: readiness.get(l.athlete_id) ?? null,
      missed: count(missed, l.athlete_id),
      waiting: count(unanswered, l.athlete_id),
      planned: planned.has(l.athlete_id),
    },
  }))
  const roster = new Set(athletes.map(a => a.id))
  const todays = assignments.filter(a => a.assigned_date === today && roster.has(a.athlete_id))
  return {
    athletes,
    today: { done: todays.filter(a => a.status === 'completed').length, planned: todays.length },
    checkedIn: checkIns.filter(c => c.log_date === today).length,
    sharingCheckIns: sharing.length,
    applications: applications.length,
    servicesToDeliver: sales.filter(s => s.kind === 'service').length,
  }
}
