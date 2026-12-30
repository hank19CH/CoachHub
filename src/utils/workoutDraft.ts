import type { SetResult } from '@/utils/setResults'

/**
 * A session in progress, kept on the phone so a reload, a locked screen or lost signal at the
 * track never loses what was logged. Removed once the session is saved to the database.
 */
export interface ExerciseDraft {
  rows: SetResult[]
  setsCompleted: number | null
  durationSeconds: number | null
  distanceMeters: number | null
  rpe: number | null
  notes: string
  status: 'open' | 'logged' | 'skipped'
}

export interface WorkoutDraft {
  startedAt: string
  index: number
  exercises: Record<string, ExerciseDraft>
  /** Whole-session effort 1-10 and the note for the coach, asked when finishing */
  effort?: number | null
  note?: string
}

const key = (athleteId: string, assignmentId: string) => `coachhub:workout:${athleteId}:${assignmentId}`

export function loadDraft(athleteId: string, assignmentId: string): WorkoutDraft | null {
  try {
    const d = JSON.parse(localStorage.getItem(key(athleteId, assignmentId)) ?? 'null')
    return d && typeof d === 'object' && d.exercises ? d : null
  } catch {
    return null
  }
}

/** False when the phone refuses storage (private browsing, full), so the screen can warn. */
export function saveDraft(athleteId: string, assignmentId: string, draft: WorkoutDraft): boolean {
  try {
    localStorage.setItem(key(athleteId, assignmentId), JSON.stringify(draft))
    return true
  } catch {
    return false
  }
}

export function clearDraft(athleteId: string, assignmentId: string): void {
  try { localStorage.removeItem(key(athleteId, assignmentId)) } catch { /* nothing stored */ }
}
