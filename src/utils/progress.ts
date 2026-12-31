/** Sums behind the dashboards. Pure functions (unit tested). */
import { addDays, isoDate, mondayOf } from '../../supabase/functions/_shared/planDelivery'
import { beats, pbCandidate, type Prescription, type SetResult } from './setResults'

// ─── Athlete: trends ────────────────────────────────────────────────
/** Finished sessions per week, oldest first. Weeks without training are there as 0. */
export function sessionsPerWeek(days: string[], today: string, weeks = 12): { week: string; count: number }[] {
  const thisWeek = mondayOf(today)
  const counts = new Map<string, number>()
  for (const d of days) counts.set(mondayOf(d), (counts.get(mondayOf(d)) ?? 0) + 1)
  return Array.from({ length: weeks }, (_, i) => {
    const week = addDays(thisWeek, (i - weeks + 1) * 7)
    return { week, count: counts.get(week) ?? 0 }
  })
}

export interface LoggedSession {
  completed_at: string
  exercise_results: { set_results: SetResult[] | null; exercise: (Prescription & { name: string }) | null }[]
}
export interface ExerciseTrend {
  key: string
  name: string
  type: 'weight' | 'time'
  /** The best result of each day it was done, oldest first */
  points: { day: string; value: number }[]
}

/**
 * One trend per exercise, compared the way personal bests are: heaviest weight, or best time over
 * the same distance. Exercises done on one day only are left out, as there is nothing to compare.
 */
export function exerciseTrends(sessions: LoggedSession[]): ExerciseTrend[] {
  const trends = new Map<string, { name: string; type: 'weight' | 'time'; days: Map<string, number> }>()
  for (const s of sessions) {
    const day = isoDate(new Date(s.completed_at))
    for (const r of s.exercise_results) {
      const best = r.exercise && pbCandidate(r.exercise.name, r.exercise, r.set_results ?? [])
      if (!best) continue
      const key = `${best.exercise_name}|${best.pb_type}`
      const trend = trends.get(key) ?? { name: best.exercise_name, type: best.pb_type, days: new Map() }
      trends.set(key, trend)
      const sameDay = trend.days.get(day)
      if (sameDay === undefined || beats(best.pb_type, best.value, sameDay)) trend.days.set(day, best.value)
    }
  }
  return [...trends]
    .map(([key, t]) => ({
      key, name: t.name, type: t.type,
      points: [...t.days].map(([day, value]) => ({ day, value })).sort((a, b) => a.day.localeCompare(b.day)),
    }))
    .filter(t => t.points.length > 1)
    .sort((a, b) => b.points.length - a.points.length || a.name.localeCompare(b.name))
}

// ─── Coach: who needs attention ─────────────────────────────────────
/** A check-in this low is worth a word with the athlete before they train */
export const LOW_READINESS = 4

export interface AthleteSignals {
  /** Newest check-in since yesterday, out of 10 */
  readiness: number | null
  /** Sessions in the last 7 days that were not done; today's still can be */
  missed: number
  /** Finished sessions the coach hasn't replied to */
  waiting: number
  /** Something still to do today or in the next 7 days */
  planned: boolean
}
export interface Reason { text: string; urgent: boolean }

export function attentionReasons(s: AthleteSignals): Reason[] {
  const reasons: Reason[] = []
  if (s.readiness !== null && s.readiness <= LOW_READINESS) reasons.push({ text: `Low check-in: ${s.readiness} of 10`, urgent: true })
  if (s.missed) reasons.push({ text: `${s.missed} ${s.missed === 1 ? 'session' : 'sessions'} not done in the last 7 days`, urgent: s.missed > 1 })
  if (s.waiting) reasons.push({ text: `${s.waiting} finished ${s.waiting === 1 ? 'session' : 'sessions'} without your feedback`, urgent: false })
  if (!s.planned) reasons.push({ text: 'Nothing planned for the next 7 days', urgent: false })
  return reasons
}

/** Athletes with a reason, the ones with something urgent first, then those with most reasons. */
export function needsAttention<T extends { signals: AthleteSignals }>(athletes: T[]): (T & { reasons: Reason[] })[] {
  const weight = (r: Reason[]) => r.reduce((n, x) => n + (x.urgent ? 10 : 1), 0)
  return athletes
    .map(a => ({ ...a, reasons: attentionReasons(a.signals) }))
    .filter(a => a.reasons.length)
    .sort((a, b) => weight(b.reasons) - weight(a.reasons))
}
