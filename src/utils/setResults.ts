/**
 * Per-set / per-rep results logged by an athlete. Pure functions, no dependencies (unit tested).
 * Stored in exercise_results.set_results; the older columns keep a summary (see summarize).
 */
export type LogMode = 'timed_reps' | 'sets' | 'simple'

export interface SetResult {
  set: number
  rep?: number
  /** Timed reps */
  seconds?: number | null
  /** Strength sets */
  reps?: string | null
  weight_kg?: number | null
}

export interface Prescription {
  sets?: number | string | null
  reps?: string | null
  distance_meters?: number | null
  weight_kg?: number | null
  duration_seconds?: number | null
  intensity_percent?: number | null
  /** Free text from the coach: "70-80%", "zone 2", "race pace" */
  intensity_prescription?: string | null
  target_time_seconds?: number | null
  tempo?: string | null
  rpe?: number | null
}

const MAX_ROWS = 40

/** First whole number in "3", "3-4" or "10 each side"; otherwise the fallback. */
export function leadingInt(v: unknown, fallback: number): number {
  const n = parseInt(String(v ?? ''), 10)
  return Number.isFinite(n) && n > 0 ? n : fallback
}

/**
 * Anything over a distance is timed rep by rep, reps or loaded work is logged set by set,
 * and unloaded holds or steady work only need sets and a duration.
 */
export function logMode(p: Prescription): LogMode {
  if (p.distance_meters) return 'timed_reps'
  if (p.weight_kg) return 'sets'
  if (p.duration_seconds) return 'simple'
  return p.reps ? 'sets' : 'simple'
}

/** Blank rows for the logger, from what the coach prescribed. */
export function blankRows(p: Prescription): SetResult[] {
  const sets = leadingInt(p.sets, 1)
  const mode = logMode(p)
  if (mode === 'simple') return []
  const rows: SetResult[] = []
  for (let set = 1; set <= sets; set++) {
    if (mode === 'sets') rows.push({ set, reps: p.reps ?? null, weight_kg: p.weight_kg ?? null })
    else for (let rep = 1; rep <= leadingInt(p.reps, 1); rep++) rows.push({ set, rep, seconds: null, weight_kg: p.weight_kg ?? null })
  }
  return rows.slice(0, MAX_ROWS)
}

/** "4.52" → 4.52, "1:02.5" → 62.5, "4,52" → 4.52, "1:02:30" → 3750. Null when it isn't a positive time. */
export function parseSeconds(text: string): number | null {
  const m = text.trim().replace(',', '.').match(/^(?:(?:(\d+):)?(\d+):)?(\d+(?:\.\d+)?|\.\d+)$/)
  if (!m) return null
  const total = Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3])
  return total > 0 ? Math.round(total * 100) / 100 : null
}

/** 4.5 → "4.50s", 62.5 → "1:02.50", 300 → "5:00", 20 → "20s" */
export function formatSeconds(seconds: number | null | undefined): string {
  if (!seconds) return ''
  const fraction = !Number.isInteger(seconds)
  const mins = Math.floor(seconds / 60)
  const rest = fraction ? (seconds - mins * 60).toFixed(2) : String(seconds - mins * 60)
  return mins ? `${mins}:${rest.padStart(fraction ? 5 : 2, '0')}` : `${rest}s`
}

/** The summary columns kept beside set_results: best time and heaviest weight. */
export function summarize(rows: SetResult[]): { seconds: number | null; weight_kg: number | null } {
  const times = rows.map(r => r.seconds).filter((n): n is number => !!n && n > 0)
  const weights = rows.map(r => r.weight_kg).filter((n): n is number => !!n && n > 0)
  return {
    seconds: times.length ? Math.min(...times) : null,
    weight_kg: weights.length ? Math.max(...weights) : null,
  }
}

/**
 * What this result competes for as a personal best, if anything: the heaviest weight, or the best
 * time over a set distance. Walks, holds and simply finishing the prescribed distance never count.
 */
export function pbCandidate(
  name: string,
  p: Prescription,
  rows: SetResult[],
): { exercise_name: string; pb_type: 'weight' | 'time'; value: number } | null {
  const best = summarize(rows)
  if (best.weight_kg) return { exercise_name: name, pb_type: 'weight', value: best.weight_kg }
  // A 20m and a 60m run are different bests even when the exercise has the same name.
  if (best.seconds && p.distance_meters) {
    return { exercise_name: `${name} ${p.distance_meters}m`, pb_type: 'time', value: best.seconds }
  }
  return null
}

export function beats(type: 'weight' | 'time', value: number, previous: number): boolean {
  return type === 'time' ? value < previous : value > previous
}

/** One line per logged rep or set, for the coach and the athlete's history. */
export function describeRows(rows: SetResult[] | null | undefined): string[] {
  return (rows ?? []).flatMap(r => {
    const load = r.weight_kg ? `${r.weight_kg} kg` : ''
    if (r.seconds) return [load ? `${formatSeconds(r.seconds)} @ ${load}` : formatSeconds(r.seconds)]
    if (load) return [r.reps ? `${r.reps} × ${load}` : load]
    return r.reps ? [`${r.reps} reps`] : []
  })
}

/** The coach's per-athlete load setting (0.85 = 85%) applied to what was prescribed. */
export function scaleLoad<T extends Prescription>(p: T, modifier: number | null | undefined): T {
  if (!modifier || Number(modifier) === 1) return p
  const m = Number(modifier)
  return {
    ...p,
    weight_kg: p.weight_kg ? Math.round(p.weight_kg * m * 2) / 2 : p.weight_kg, // nearest 0.5 kg
    intensity_percent: p.intensity_percent ? Math.round(p.intensity_percent * m) : p.intensity_percent,
  }
}

/** What the coach asked for, in one line: "2 × 3 × 20m", "5 × 5 @ 80% · tempo 3-1-1", "2 × 30s · RPE 7". */
export function describePrescription(p: Prescription): string {
  const parts = [p.sets, p.reps, p.distance_meters && `${p.distance_meters}m`, formatSeconds(p.duration_seconds)]
  const load = [p.weight_kg && `${p.weight_kg} kg`, p.intensity_percent && `${p.intensity_percent}%`].filter(Boolean).join(', ')
  return [
    [parts.filter(Boolean).join(' × '), load && `@ ${load}`].filter(Boolean).join(' '),
    p.intensity_prescription,
    p.target_time_seconds && `target ${formatSeconds(p.target_time_seconds)}`,
    p.tempo && `tempo ${p.tempo}`,
    p.rpe && `RPE ${p.rpe}`,
  ].filter(Boolean).join(' · ')
}

export function formatPbValue(pbType: 'weight' | 'reps' | 'time' | 'distance', value: number): string {
  if (pbType === 'weight') return `${value} kg`
  if (pbType === 'reps') return `${value} reps`
  if (pbType === 'distance') return `${value} m`
  return formatSeconds(value)
}
