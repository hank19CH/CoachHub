import { supabase } from '@/lib/supabase'

/** A finished session as its athlete sees it. */
export interface SessionResult {
  id: string
  assignment_id: string | null
  completed_at: string
  duration_minutes: number | null
  overall_rpe: number | null
  coach_feedback: string | null
  feedback_at: string | null
  assignment: {
    assigned_date: string
    load_modifier: number | null
    workout: { name: string } | null
    coach: { id: string; display_name: string } | null
  } | null
  session_feedback: { notes: string | null } | null
  exercise_results: any[]
}

const SUMMARY = `
  id, assignment_id, completed_at, duration_minutes, overall_rpe, coach_feedback, feedback_at,
  assignment:workout_assignments!workout_completions_assignment_id_fkey(
    assigned_date, load_modifier,
    workout:workouts(name),
    coach:profiles!workout_assignments_coach_id_fkey(id, display_name)
  )`

/** One finished session, looked up by its assignment: the same id the session had before it was done. */
export async function fetchResult(athleteId: string, assignmentId: string): Promise<SessionResult | null> {
  const { data, error } = await supabase
    .from('workout_completions')
    .select(`${SUMMARY}, session_feedback(notes), exercise_results(*, exercise:exercises(*))`)
    .eq('athlete_id', athleteId)
    .eq('assignment_id', assignmentId)
    .order('completed_at', { ascending: true })
    .limit(1)
    .maybeSingle()
  if (error) throw error
  return data as unknown as SessionResult | null
}

/** Finished sessions, newest first. */
export async function fetchRecentResults(athleteId: string, from: number, count: number): Promise<SessionResult[]> {
  const { data, error } = await supabase
    .from('workout_completions')
    .select(SUMMARY)
    .eq('athlete_id', athleteId)
    .not('assignment_id', 'is', null)
    .order('completed_at', { ascending: false })
    .range(from, from + count - 1)
  if (error) throw error
  return (data ?? []) as unknown as SessionResult[]
}
