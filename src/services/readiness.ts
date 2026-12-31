import { addDays, isoDate } from '@/utils/dates'
import { supabase } from '@/lib/supabase'
import type { Database } from '@/types/database'

type ReadinessLog = Database['public']['Tables']['readiness_logs']['Row']
type ReadinessLogInsert = Database['public']['Tables']['readiness_logs']['Insert']
type SessionFeedback = Database['public']['Tables']['session_feedback']['Row']
type SessionFeedbackInsert = Database['public']['Tables']['session_feedback']['Insert']

export type AthleteReadiness = ReadinessLog & { athlete: { display_name: string } | null }

export const readinessService = {
  /**
   * Submit a daily readiness check-in
   */
  async submitReadinessLog(log: ReadinessLogInsert): Promise<ReadinessLog> {
    // Upsert — one entry per athlete per day
    const { data, error } = (await (supabase
      .from('readiness_logs') as any)
      .upsert(log, { onConflict: 'athlete_id,log_date' })
      .select()
      .single()) as { data: any; error: any }

    if (error) {
      console.error('Error submitting readiness log:', error)
      throw new Error('Failed to submit readiness check-in')
    }
    return data
  },

  async deleteCheckIn(id: string): Promise<void> {
    const { data, error } = await supabase.from('readiness_logs').delete().eq('id', id).select('id')
    if (error) throw error
    if (!data?.length) throw new Error('The check-in was not deleted')
  },

  /**
   * Get today's readiness log for an athlete
   */
  async getTodayLog(athleteId: string): Promise<ReadinessLog | null> {
    const today = isoDate(new Date())

    const { data, error } = await supabase
      .from('readiness_logs')
      .select('*')
      .eq('athlete_id', athleteId)
      .eq('log_date', today)
      .maybeSingle()

    if (error) {
      console.error('Error fetching today readiness:', error)
      return null
    }
    return data
  },

  /**
   * Get readiness history for an athlete (last N days)
   */
  async getReadinessHistory(athleteId: string, days = 30): Promise<ReadinessLog[]> {
    const fromDate = new Date()
    fromDate.setDate(fromDate.getDate() - days)

    const { data, error } = await supabase
      .from('readiness_logs')
      .select('*')
      .eq('athlete_id', athleteId)
      .gte('log_date', isoDate(fromDate))
      .order('log_date', { ascending: false })

    if (error) {
      console.error('Error fetching readiness history:', error)
      throw new Error('Failed to fetch readiness history')
    }
    return data || []
  },

  /**
   * The newest check-in from each athlete who shares them with this coach, since yesterday, lowest score first
   */
  async getCoachAthletesReadiness(coachId: string): Promise<AthleteReadiness[]> {
    const { data: links, error: linksError } = await supabase
      .from('coach_athletes').select('athlete_id').eq('coach_id', coachId).eq('status', 'active')
    if (linksError) throw linksError
    if (!links?.length) return []

    const { data, error } = await supabase
      .from('readiness_logs')
      .select('*, athlete:profiles!readiness_logs_athlete_id_fkey(display_name)')
      .in('athlete_id', links.map(l => l.athlete_id))
      .gte('log_date', addDays(isoDate(new Date()), -1))
      .order('log_date', { ascending: false })
    if (error) throw error

    const newest = new Map<string, AthleteReadiness>()
    for (const log of (data ?? []) as unknown as AthleteReadiness[]) {
      if (!newest.has(log.athlete_id)) newest.set(log.athlete_id, log)
    }
    return [...newest.values()].sort((a, b) => (a.subjective_score ?? 11) - (b.subjective_score ?? 11))
  },

  // ============================================
  // Session Feedback
  // ============================================

  /**
   * Submit post-session feedback
   */
  async submitSessionFeedback(feedback: SessionFeedbackInsert): Promise<SessionFeedback> {
    const { data, error } = (await (supabase
      .from('session_feedback') as any)
      .insert(feedback)
      .select()
      .single()) as { data: any; error: any }

    if (error) {
      console.error('Error submitting session feedback:', error)
      throw new Error('Failed to submit session feedback')
    }
    return data
  },

  /**
   * Get session feedback for a completion
   */
  async getSessionFeedback(completionId: string): Promise<SessionFeedback | null> {
    const { data, error } = await supabase
      .from('session_feedback')
      .select('*')
      .eq('completion_id', completionId)
      .maybeSingle()

    if (error) {
      console.error('Error fetching session feedback:', error)
      return null
    }
    return data
  },

  /**
   * Get session feedback history for an athlete
   */
  async getAthleteFeedbackHistory(athleteId: string, limit = 20): Promise<SessionFeedback[]> {
    // Join through workout_completions to get athlete's feedback
    const { data, error } = await supabase
      .from('session_feedback')
      .select(`
        *,
        completion:workout_completions!session_feedback_completion_id_fkey(
          athlete_id,
          completed_at
        )
      `)
      .order('created_at', { ascending: false })
      .limit(limit)

    if (error) {
      console.error('Error fetching feedback history:', error)
      throw new Error('Failed to fetch feedback history')
    }

    // Filter for the specific athlete (post-query filter since we can't filter on joined table in same query easily)
    return (data || []).filter((fb: any) => {
      const completion = Array.isArray(fb.completion) ? fb.completion[0] : fb.completion
      return completion?.athlete_id === athleteId
    })
  },
}
