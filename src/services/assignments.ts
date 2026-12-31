import { addDays, isoDate } from '@/utils/dates'
import { fetchShares, type Share } from '@/services/sharing'
import { supabase } from '@/lib/supabase'
import type { Database } from '@/types/database'
import { updateStreak } from '@/utils/streaks'
import { beats, formatPbValue, pbCandidate, scaleLoad, type SetResult } from '@/utils/setResults'

type WorkoutAssignment = Database['public']['Tables']['workout_assignments']['Row']
type WorkoutAssignmentInsert = Database['public']['Tables']['workout_assignments']['Insert']
type WorkoutAssignmentUpdate = Database['public']['Tables']['workout_assignments']['Update']

export interface Assignment {
  id: string
  workout_id: string
  athlete_id: string
  coach_id: string
  assigned_date: string
  status: 'pending' | 'completed' | 'skipped'
  notes: string | null
  created_at: string
  workout: {
    id: string
    name: string
    description: string | null
    estimated_duration_min: number | null
    workout_type: string | null
  } | null
  coach: {
    id: string
    display_name: string
    username: string
    avatar_url: string | null
  } | null
  exercises?: Exercise[]
}

export interface Exercise {
  id: string
  workout_id: string
  name: string
  order_index: number
  sets: number | null
  reps: string | null
  weight_kg: number | null
  duration_seconds: number | null
  distance_meters: number | null
  rpe: number | null
  intensity_percent: number | null
  rest_seconds: number | null
  notes: string | null
  category?: string | null
  description?: string | null
  video_url?: string | null
  intensity_prescription?: string | null
  target_time_seconds?: number | null
  tempo?: string | null
  superset_group?: number | null
  is_section_header?: boolean
  /** A video or short lesson to tick off, not an exercise */
  is_lesson?: boolean
}

// ─── Workout Completion Types ───────────────────────────────────────────────

export interface ExerciseResultData {
  exercise_id: string
  sets_completed: number | null
  reps_completed: string | null
  weight_used_kg: number | null
  duration_seconds: number | null
  distance_meters: number | null
  rpe: number | null
  is_pb: boolean
  notes: string | null
  set_results: SetResult[]
}

// ─── Workout Completion Functions ───────────────────────────────────────────

/**
 * Save a finished session: completion, one result per logged exercise, assignment status, bests.
 * Safe to call again after a dropped connection: it picks up the completion the first try created.
 */
export async function completeWorkout(
  assignmentId: string,
  athleteId: string,
  completionData: {
    durationMinutes: number | null
    athleteNotes: string | null
    overallRpe: number | null
    exerciseResults: ExerciseResultData[]
    exercises: Exercise[]
  }
): Promise<{ success: boolean; completionId?: string; pbExerciseIds?: string[]; error?: string }> {
  try {
    const { results, bests } = await markPersonalBests(athleteId, completionData.exercises, completionData.exerciseResults)

    const { data: previousTry, error: previousError } = (await supabase
      .from('workout_completions')
      .select('id, exercise_results(id, exercise_id)')
      .eq('assignment_id', assignmentId)
      .eq('athlete_id', athleteId)
      .order('completed_at', { ascending: true })
      .limit(1)
      .maybeSingle()) as { data: { id: string; exercise_results: { id: string; exercise_id: string }[] } | null; error: any }
    if (previousError) throw previousError

    // 1. Completion record
    let completionId = previousTry?.id
    if (!completionId) {
      const { data: completion, error: completionError } = await supabase
        .from('workout_completions')
        .insert({
          assignment_id: assignmentId,
          athlete_id: athleteId,
          completed_at: new Date().toISOString(),
          duration_minutes: completionData.durationMinutes,
          overall_rpe: completionData.overallRpe,
          has_pb: results.some(r => r.is_pb),
          caption: null,
          shared_exercise_ids: [],
          share_settings: {}
        })
        .select('id')
        .single()
      if (completionError) throw completionError
      completionId = completion.id as string
    }

    // The note goes in session_feedback, which only the athlete and their coaches can read.
    // workout_completions can be read by everyone who sees the session shared in a post.
    if (completionData.athleteNotes) {
      const { error: noteError } = await (supabase.from('session_feedback') as any).upsert(
        { completion_id: completionId, session_rpe: completionData.overallRpe, notes: completionData.athleteNotes },
        { onConflict: 'completion_id' },
      )
      if (noteError) throw noteError
    }

    // 2. Exercise results (one insert, so they save together or not at all)
    let saved = previousTry?.exercise_results ?? []
    if (results.length > 0 && saved.length === 0) {
      const { data: inserted, error: resultsError } = (await (supabase.from('exercise_results') as any)
        .insert(results.map(r => ({ ...r, completion_id: completionId })))
        .select('id, exercise_id')) as { data: { id: string; exercise_id: string }[] | null; error: any }
      if (resultsError) throw resultsError
      saved = inserted ?? []
    }
    await savePersonalBests(assignmentId, athleteId, bests, new Map(saved.map(r => [r.exercise_id, r.id])))

    // 3. Update assignment status to completed
    //    (a row the database's access rules hide is skipped without an error, so check one changed)
    const { data: updated, error: updateError } = await supabase
      .from('workout_assignments')
      .update({ status: 'completed' })
      .eq('id', assignmentId)
      .select('id')

    if (updateError) throw updateError
    if (!updated?.length) throw new Error('The session could not be marked as completed')

    // 4. Update workout streak
    await updateStreak(athleteId)

    return { success: true, completionId, pbExerciseIds: results.filter(r => r.is_pb).map(r => r.exercise_id) }
  } catch (error: any) {
    console.error('Error completing workout:', error)
    return { success: false, error: error.message }
  }
}

interface NewBest {
  exercise_id: string
  exercise_name: string
  pb_type: 'weight' | 'time'
  value: number
  /** The first result is stored as a baseline; only beating an earlier one is celebrated. */
  improved: boolean
}

/** Compare a session with the athlete's stored bests, and flag the results that beat one. */
async function markPersonalBests(
  athleteId: string,
  exercises: Exercise[],
  results: ExerciseResultData[]
): Promise<{ results: ExerciseResultData[]; bests: NewBest[] }> {
  const byId = new Map(exercises.map(e => [e.id, e]))
  const bests = new Map<string, NewBest>()
  for (const r of results) {
    const exercise = byId.get(r.exercise_id)
    const c = exercise && pbCandidate(exercise.name, exercise, r.set_results)
    if (!c) continue
    const key = `${c.exercise_name}|${c.pb_type}`
    const current = bests.get(key)
    if (!current || beats(c.pb_type, c.value, current.value)) {
      bests.set(key, { ...c, exercise_id: r.exercise_id, improved: false })
    }
  }
  if (bests.size === 0) return { results: results.map(r => ({ ...r, is_pb: false })), bests: [] }

  const { data: stored, error } = (await supabase
    .from('personal_bests')
    .select('exercise_name, pb_type, value')
    .eq('athlete_id', athleteId)
    .in('exercise_name', [...bests.values()].map(b => b.exercise_name))) as
    { data: { exercise_name: string; pb_type: string; value: number }[] | null; error: any }
  // Bests are extra: if they can't be read, still save the session, without touching them.
  if (error) {
    console.error('Error reading personal bests:', error)
    return { results: results.map(r => ({ ...r, is_pb: false })), bests: [] }
  }

  const previous = new Map((stored ?? []).map(b => [`${b.exercise_name}|${b.pb_type}`, Number(b.value)]))
  const toSave = [...bests.entries()].flatMap(([key, best]) => {
    const old = previous.get(key)
    if (old === undefined) return [best]
    return beats(best.pb_type, best.value, old) ? [{ ...best, improved: true }] : []
  })
  const improvedIds = new Set(toSave.filter(b => b.improved).map(b => b.exercise_id))
  return { results: results.map(r => ({ ...r, is_pb: improvedIds.has(r.exercise_id) })), bests: toSave }
}

/**
 * Best-effort: the session is already saved, so a failure here is logged and never blocks it.
 * Bests are private to the athlete and the coaches who may see them; nothing is posted unless the athlete shares it.
 */
async function savePersonalBests(
  assignmentId: string,
  athleteId: string,
  bests: NewBest[],
  resultIds: Map<string, string>
): Promise<void> {
  for (const best of bests) {
    const { error } = await supabase
      .from('personal_bests')
      .upsert({
        athlete_id: athleteId,
        exercise_name: best.exercise_name,
        pb_type: best.pb_type,
        value: best.value,
        achieved_at: new Date().toISOString(),
        exercise_result_id: resultIds.get(best.exercise_id) ?? null,
        source: 'logged',
      }, {
        onConflict: 'athlete_id,exercise_name,pb_type'
      })
    if (error) {
      console.error('Error saving personal best:', error)
      continue
    }
    if (best.improved) {
      await notifyPersonalBest(assignmentId, athleteId, best.exercise_name, best.pb_type, best.value)
    }
  }
}

/**
 * PB notifications: one for the athlete ("New PB"), one ("Alex hit a PB") for each coach who may see it:
 * the one who set this session, and any the athlete shares bests with. Best-effort — never blocks a workout completion.
 */
async function notifyPersonalBest(
  assignmentId: string,
  athleteId: string,
  exerciseName: string,
  pbType: 'weight' | 'reps' | 'time' | 'distance',
  value: number
): Promise<void> {
  try {
    const pretty = formatPbValue(pbType, value)
    const [{ data: athlete }, { data: links }, { data: session }, sharedWith] = await Promise.all([
      supabase.from('profiles').select('display_name, username').eq('id', athleteId).maybeSingle(),
      supabase.from('coach_athletes').select('coach_id').eq('athlete_id', athleteId).eq('status', 'active'),
      supabase.from('workout_assignments').select('coach_id').eq('id', assignmentId).maybeSingle(),
      fetchShares({ athlete_id: athleteId, kind: 'personal_bests', status: 'approved' }),
    ]) as [{ data: { display_name: string; username: string } | null }, { data: { coach_id: string }[] | null },
      { data: { coach_id: string | null } | null }, Share[]]
    const maySee = new Set([session?.coach_id, ...sharedWith.map(s => s.coach_id)])
    const coaches = (links ?? []).filter(l => maySee.has(l.coach_id))

    const name = athlete?.display_name || 'Your athlete'
    const own = {
      user_id: athleteId,
      actor_id: athleteId,
      type: 'personal_best',
      title: `New PB: ${exerciseName}`,
      message: `${pretty} — your best yet.`,
      action_url: '/athlete/dashboard?view=progress',
    }
    const forCoaches = coaches.map(c => ({
      user_id: c.coach_id,
      actor_id: athleteId,
      type: 'personal_best',
      title: `${name} hit a PB`,
      message: `${exerciseName}: ${pretty}`,
      action_url: `/coach/athletes/${athleteId}`,
    }))
    // Separate inserts so a policy refusal on one never drops the other
    await (supabase as any).from('notifications').insert(own)
    if (forCoaches.length) await (supabase as any).from('notifications').insert(forCoaches)
  } catch (error) {
    console.error('Error sending PB notifications:', error)
  }
}

// ─── Assignments Service ────────────────────────────────────────────────────

export const assignmentsService = {
  /**
   * Create a new workout assignment
   */
  async createAssignment(data: {
    workoutId: string
    athleteId: string
    coachId: string
    assignedDate: string
    notes?: string
  }): Promise<WorkoutAssignment> {
    const { data: assignment, error } = await supabase
      .from('workout_assignments')
      .insert({
        workout_id: data.workoutId,
        athlete_id: data.athleteId,
        coach_id: data.coachId,
        assigned_date: data.assignedDate,
        notes: data.notes || null,
        status: 'pending'
      })
      .select()
      .single()

    if (error) {
      console.error('Error creating assignment:', error)
      throw new Error('Failed to create workout assignment')
    }

    return assignment
  },

  /**
   * Create multiple assignments at once (batch assign)
   */
  async createBatchAssignments(data: {
    workoutId: string
    athleteIds: string[]
    coachId: string
    assignedDate: string
    notes?: string
  }): Promise<WorkoutAssignment[]> {
    const assignments: WorkoutAssignmentInsert[] = data.athleteIds.map(athleteId => ({
      workout_id: data.workoutId,
      athlete_id: athleteId,
      coach_id: data.coachId,
      assigned_date: data.assignedDate,
      notes: data.notes || null,
      status: 'pending'
    }))

    const { data: createdAssignments, error } = await supabase
      .from('workout_assignments')
      .insert(assignments)
      .select()

    if (error) {
      console.error('Error creating batch assignments:', error)
      throw new Error('Failed to create workout assignments')
    }

    return createdAssignments
  },

  /**
   * Get all assignments for a specific coach
   */
  async getCoachAssignments(coachId: string): Promise<any[]> {
    const { data, error } = await supabase
      .from('workout_assignments')
      .select(`
        *,
        workout:workouts (
          id,
          name,
          workout_type,
          estimated_duration_min
        ),
        athlete:profiles!workout_assignments_athlete_id_fkey (
          id,
          display_name,
          username,
          avatar_url
        )
      `)
      .eq('coach_id', coachId)
      .order('assigned_date', { ascending: true })

    if (error) {
      console.error('Error fetching coach assignments:', error)
      throw new Error('Failed to fetch assignments')
    }

    return data || []
  },

  /**
   * Get assignments for a specific athlete
   */
  async getAthleteAssignments(athleteId: string): Promise<any[]> {
    const { data, error } = await supabase
      .from('workout_assignments')
      .select(`
        *,
        workout:workouts (
          id,
          name,
          description,
          workout_type,
          estimated_duration_min,
          exercises (
            id,
            name,
            sets,
            reps,
            order_index
          )
        ),
        coach:profiles!workout_assignments_coach_id_fkey (
          id,
          display_name,
          username,
          avatar_url
        )
      `)
      .eq('athlete_id', athleteId)
      .order('assigned_date', { ascending: true })

    if (error) {
      console.error('Error fetching athlete assignments:', error)
      throw new Error('Failed to fetch assignments')
    }

    return data || []
  },

  /**
   * Fetch assignments for a specific date with complete workout details
   * Used by athlete dashboard for date navigation
   */
  async fetchAssignmentsForDate(
    athleteId: string,
    date: string
  ): Promise<Assignment[]> {
    const { data, error } = await supabase
      .from('workout_assignments')
      .select(`
        id,
        workout_id,
        athlete_id,
        coach_id,
        assigned_date,
        status,
        notes,
        created_at,
        load_modifier,
        workout:workouts (
          id,
          name,
          description,
          estimated_duration_min,
          workout_type
        ),
        coach:profiles!workout_assignments_coach_id_fkey (
          id,
          display_name,
          username,
          avatar_url
        )
      `)
      .eq('athlete_id', athleteId)
      .eq('assigned_date', date)
      .order('created_at', { ascending: true })

    if (error) {
      console.error('Error fetching assignments for date:', error)
      throw new Error('Failed to fetch assignments for the selected date')
    }

    // For each assignment, fetch exercises
    const assignmentsWithExercises = await Promise.all(
      (data || []).map(async (assignment: any) => {
        const { data: exercises, error: exercisesError } = await supabase
          .from('exercises')
          .select('*')
          .eq('workout_id', assignment.workout_id)
          .order('order_index', { ascending: true })

        if (exercisesError) {
          console.error('Error fetching exercises:', exercisesError)
          return { ...assignment, exercises: [] }
        }

        return {
          ...assignment,
          exercises: (exercises || []).map((e: any) => scaleLoad(e, assignment.load_modifier))
        }
      })
    )

    return assignmentsWithExercises as Assignment[]
  },

  /**
   * One assignment with its exercises, whatever its date, so a session can be done early or late.
   */
  async fetchAssignmentById(athleteId: string, assignmentId: string): Promise<Assignment | null> {
    const { data, error } = await supabase
      .from('workout_assignments')
      .select(`
        id,
        workout_id,
        athlete_id,
        coach_id,
        assigned_date,
        status,
        notes,
        created_at,
        load_modifier,
        workout:workouts (
          id,
          name,
          description,
          estimated_duration_min,
          workout_type
        ),
        coach:profiles!workout_assignments_coach_id_fkey (
          id,
          display_name,
          username,
          avatar_url
        )
      `)
      .eq('athlete_id', athleteId)
      .eq('id', assignmentId)
      .maybeSingle()

    if (error) throw new Error('Could not load this workout. Check your connection and try again.')
    if (!data) return null

    const { data: exercises, error: exercisesError } = await supabase
      .from('exercises')
      .select('*')
      .eq('workout_id', (data as any).workout_id)
      .order('order_index', { ascending: true })
    if (exercisesError) throw new Error('Could not load the exercises. Check your connection and try again.')

    return { ...(data as any), exercises: (exercises || []).map((e: any) => scaleLoad(e, (data as any).load_modifier)) } as Assignment
  },

  /**
   * Sessions from the last 14 days that were never done, so a missed one can still be opened or moved.
   */
  async fetchMissedAssignments(athleteId: string): Promise<Assignment[]> {
    const now = isoDate(new Date())
    const { data, error } = await supabase
      .from('workout_assignments')
      .select('id, workout_id, assigned_date, status, athlete_id, coach_id, notes, created_at, workout:workouts(id, name, description, workout_type, estimated_duration_min)')
      .eq('athlete_id', athleteId)
      .eq('status', 'pending')
      .lt('assigned_date', now)
      .gte('assigned_date', addDays(now, -14))
      .order('assigned_date', { ascending: true })

    if (error) {
      console.error('Error fetching missed assignments:', error)
      return []
    }
    return (data || []) as unknown as Assignment[]
  },

  /**
   * Sessions still to do in the next 7 days. One finished early is left out; its own day shows it as done.
   */
  async fetchUpcomingAssignments(athleteId: string): Promise<Assignment[]> {
    const today = isoDate(new Date())
    const nextWeek = new Date()
    nextWeek.setDate(nextWeek.getDate() + 7)
    const nextWeekStr = isoDate(nextWeek)

    const { data, error } = await supabase
      .from('workout_assignments')
      .select(`
        id,
        workout_id,
        assigned_date,
        status,
        athlete_id,
        coach_id,
        notes,
        created_at,
        workout:workouts (
          id,
          name,
          description,
          workout_type,
          estimated_duration_min
        ),
        coach:profiles!workout_assignments_coach_id_fkey (
          id,
          display_name,
          username,
          avatar_url
        )
      `)
      .eq('athlete_id', athleteId)
      .eq('status', 'pending')
      .gt('assigned_date', today)
      .lte('assigned_date', nextWeekStr)
      .order('assigned_date', { ascending: true })
      .limit(6)

    if (error) {
      console.error('Error fetching upcoming assignments:', error)
      return []
    }

    return (data || []) as unknown as Assignment[]
  },

  /**
   * Get assignment statistics for the athlete
   */
  async getAssignmentStats(athleteId: string): Promise<{
    thisWeek: number
    completed: number
    pending: number
    completionRate: number
  }> {
    const today = new Date()
    const dayOfWeek = today.getDay()
    const diff = dayOfWeek === 0 ? -6 : 1 - dayOfWeek
    const monday = new Date(today)
    monday.setDate(today.getDate() + diff)
    const mondayStr = isoDate(monday)
    const todayStr = isoDate(today)

    const { count: thisWeekCount } = await supabase
      .from('workout_assignments')
      .select('*', { count: 'exact', head: true })
      .eq('athlete_id', athleteId)
      .gte('assigned_date', mondayStr)
      .lte('assigned_date', todayStr)

    const { count: completedCount } = await supabase
      .from('workout_assignments')
      .select('*', { count: 'exact', head: true })
      .eq('athlete_id', athleteId)
      .eq('status', 'completed')
      .gte('assigned_date', mondayStr)
      .lte('assigned_date', todayStr)

    const { count: pendingCount } = await supabase
      .from('workout_assignments')
      .select('*', { count: 'exact', head: true })
      .eq('athlete_id', athleteId)
      .eq('status', 'pending')
      .lte('assigned_date', todayStr)

    const completionRate = thisWeekCount && thisWeekCount > 0
      ? Math.round((completedCount || 0) / thisWeekCount * 100)
      : 0

    return {
      thisWeek: thisWeekCount || 0,
      completed: completedCount || 0,
      pending: pendingCount || 0,
      completionRate
    }
  },

  /**
   * Get assignments for a specific date range
   */
  async getAssignmentsByDateRange(
    coachId: string,
    startDate: string,
    endDate: string
  ): Promise<any[]> {
    const { data, error } = await supabase
      .from('workout_assignments')
      .select(`
        *,
        workout:workouts (
          id,
          name,
          workout_type
        ),
        athlete:profiles!workout_assignments_athlete_id_fkey (
          id,
          display_name,
          username
        )
      `)
      .eq('coach_id', coachId)
      .gte('assigned_date', startDate)
      .lte('assigned_date', endDate)
      .order('assigned_date', { ascending: true })

    if (error) {
      console.error('Error fetching assignments by date:', error)
      throw new Error('Failed to fetch assignments')
    }

    return data || []
  },

  /**
   * Get pending assignments count for an athlete
   */
  async getPendingAssignmentsCount(athleteId: string): Promise<number> {
    const today = isoDate(new Date())

    const { count, error } = await supabase
      .from('workout_assignments')
      .select('*', { count: 'exact', head: true })
      .eq('athlete_id', athleteId)
      .eq('status', 'pending')
      .gte('assigned_date', today)

    if (error) {
      console.error('Error counting pending assignments:', error)
      return 0
    }

    return count || 0
  },

  /**
   * Update assignment status
   */
  async updateAssignmentStatus(
    assignmentId: string,
    status: 'pending' | 'completed' | 'skipped'
  ): Promise<WorkoutAssignment> {
    const { data, error } = await supabase
      .from('workout_assignments')
      .update({ status })
      .eq('id', assignmentId)
      .select()
      .single()

    if (error) {
      console.error('Error updating assignment status:', error)
      throw new Error('Failed to update assignment status')
    }

    return data
  },

  /**
   * Reschedule an assignment (change the assigned date)
   */
  async rescheduleAssignment(
    assignmentId: string,
    newDate: string
  ): Promise<WorkoutAssignment> {
    const { data, error } = await supabase
      .from('workout_assignments')
      .update({ assigned_date: newDate })
      .eq('id', assignmentId)
      .select()
      .single()

    if (error) {
      console.error('Error rescheduling assignment:', error)
      throw new Error('Failed to reschedule assignment')
    }

    return data
  },

  /**
   * Other sessions the athlete already has on a day, so moving one there can warn first.
   */
  async sessionsOnDay(athleteId: string, date: string, exceptId: string): Promise<string[]> {
    const { data, error } = (await supabase
      .from('workout_assignments')
      .select('id, workout:workouts(name)')
      .eq('athlete_id', athleteId)
      .eq('assigned_date', date)
      .neq('id', exceptId)) as { data: { workout: { name: string } | null }[] | null; error: any }
    if (error) throw new Error('Could not check that day. Try again.')
    return (data ?? []).map(a => a.workout?.name ?? 'Workout')
  },

  /**
   * Update assignment notes
   */
  async updateAssignmentNotes(
    assignmentId: string,
    notes: string
  ): Promise<WorkoutAssignment> {
    const { data, error } = await supabase
      .from('workout_assignments')
      .update({ notes })
      .eq('id', assignmentId)
      .select()
      .single()

    if (error) {
      console.error('Error updating assignment notes:', error)
      throw new Error('Failed to update assignment notes')
    }

    return data
  },

  /**
   * Delete an assignment
   */
  async deleteAssignment(assignmentId: string): Promise<void> {
    const { error } = await supabase
      .from('workout_assignments')
      .delete()
      .eq('id', assignmentId)

    if (error) {
      console.error('Error deleting assignment:', error)
      throw new Error('Failed to delete assignment')
    }
  },

  /**
   * Get assignments for a specific workout
   */
  async getWorkoutAssignments(workoutId: string): Promise<any[]> {
    const { data, error } = await supabase
      .from('workout_assignments')
      .select(`
        *,
        athlete:profiles!workout_assignments_athlete_id_fkey (
          id,
          display_name,
          username,
          avatar_url
        )
      `)
      .eq('workout_id', workoutId)
      .order('assigned_date', { ascending: true })

    if (error) {
      console.error('Error fetching workout assignments:', error)
      throw new Error('Failed to fetch workout assignments')
    }

    return data || []
  },

  /**
   * Get today's assignments for an athlete
   */
  async getTodaysAssignments(athleteId: string): Promise<any[]> {
    const today = isoDate(new Date())

    const { data, error } = await supabase
      .from('workout_assignments')
      .select(`
        *,
        workout:workouts (
          id,
          name,
          description,
          workout_type,
          estimated_duration_min,
          exercises (
            id,
            name,
            order_index
          )
        ),
        coach:profiles!workout_assignments_coach_id_fkey (
          id,
          display_name,
          avatar_url
        )
      `)
      .eq('athlete_id', athleteId)
      .eq('assigned_date', today)
      .eq('status', 'pending')
      .order('created_at', { ascending: true })

    if (error) {
      console.error('Error fetching today\'s assignments:', error)
      throw new Error('Failed to fetch today\'s assignments')
    }

    return data || []
  }
}
