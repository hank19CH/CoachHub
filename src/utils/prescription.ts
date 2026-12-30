import type { ImportExercise } from '@/types/import'

const clock = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}:${String(Math.round((s % 60) * 100) / 100).padStart(2, '0')}` : `${s}s`)

/** One line a coach can check against their file: "4 × 6 · 75% · rest 3:00" */
export function prescriptionText(ex: ImportExercise): string {
  const work = [ex.reps, ex.distance_meters && `${ex.distance_meters}m`, ex.duration_seconds && clock(ex.duration_seconds)].filter(Boolean).join(', ')
  return [
    ex.sets && work ? `${ex.sets} × ${work}` : ex.sets ? `${ex.sets} sets` : work,
    ex.intensity_percent && `${ex.intensity_percent}%`,
    ex.weight,
    ex.rpe && `RPE ${ex.rpe}`,
    ex.target_time_seconds && `target ${clock(ex.target_time_seconds)}`,
    ex.tempo && `tempo ${ex.tempo}`,
    ex.rest_seconds && `rest ${clock(ex.rest_seconds)}`,
  ].filter(Boolean).join(' · ')
}
