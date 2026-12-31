// --- Plan Type Classification ---

/** The four training document structures CoachHub recognises */
export type PlanType =
  | 'single_session'    // One workout, fixed prescription
  | 'evolving_session'  // One session repeated N weeks, prescription changes each week
  | 'block_plan'        // Multiple sessions across a mesocycle
  | 'season_plan'       // Multiple blocks chained, full season or annual plan

/** Human-readable labels for UI display */
export const PLAN_TYPE_LABELS: Record<PlanType, string> = {
  single_session:   'Single Session',
  evolving_session: 'Evolving Session',
  block_plan:       'Block Plan',
  season_plan:      'Season / Annual Plan',
}

/** Descriptions shown in the plan type selector UI */
export const PLAN_TYPE_DESCRIPTIONS: Record<PlanType, string> = {
  single_session:   'One workout with a fixed prescription. No week-to-week changes.',
  evolving_session: 'One session repeated over several weeks. Prescription changes each week.',
  block_plan:       'Multiple sessions (e.g. Mon/Wed/Fri) that evolve across a training block.',
  season_plan:      'Multiple blocks chained together. A full season or annual plan.',
}

// --- Session & Exercise Types ---

/** Exercise prescription within a self-contained plan session */
export interface SessionExercise {
  order: number
  name: string
  raw_name?: string           // coach's original shorthand (e.g. "PP" for "Push Press")
  sets: number | string
  reps?: string           // e.g. "6", "6 e/s", "30s", "10 Fly"
  distance_meters?: number
  duration_seconds?: number
  rest_seconds?: number
  load_percent?: number   // % of 1RM
  intensity_percent?: number
  target_time_seconds?: number
  weight?: string
  rpe?: number
  tempo?: string
  category?: string
  notes?: string
  description?: string            // how to do it, shown to the athlete
  video_url?: string              // the coach's demo video
  intensity_prescription?: string // free text: "70-80%", "zone 2", "race pace"
  superset_group?: string
  is_section_header?: boolean
  is_lesson?: boolean             // a video or lesson to tick off: name, video_url, description
}

export interface ImportBlock {
  name: string
  blockType?: string  // e.g. "hypertrophy", "strength", "peaking", "gpp", "spp"
  weeks: ImportWeek[]
}

export interface ImportResult {
  programName: string
  durationWeeks: number
  startDate?: string      // YYYY-MM-DD; the plan starts on the Monday of this week (default: next Monday)
  periodization?: 'linear' | 'undulating' | 'block' | 'conjugate' | 'mixed'
  sport?: string
  blocks: ImportBlock[]   // primary: blocks containing weeks
  detectedPlanType?: PlanType
}

export interface ImportWeek {
  weekNumber: number
  name?: string
  workouts: ImportWorkout[]
}

export interface ImportWorkout {
  name: string
  dayOfWeek: number // 1-7 (Monday-Sunday)
  description?: string
  sessionType?: string // e.g. "speed", "strength", "power", "conditioning"
  exercises: ImportExercise[]
}

export interface ImportExercise {
  name: string
  raw_name?: string // original text exactly as written by the coach (before AI interpretation)
  sets?: number | string // Can be "3" or "3-4" — ranges preserved
  reps?: string // Can be "8-10" or "5" or "max" or "2+1"
  weight?: string // Can be "80%" or "135 lbs"
  duration_seconds?: number
  distance_meters?: number
  intensity_percent?: number // % of max (e.g. 80 for 80% 1RM, 95 for 95% sprint)
  rest_seconds?: number // rest between sets/reps in seconds
  target_time_seconds?: number // target completion time
  tempo?: string // lifting tempo "3-1-X-0"
  rpe?: number // rate of perceived exertion 1-10
  category?: string // movement category (sprint, drill, interval, compound_lift, etc.)
  notes?: string
  superset_group?: string // exercises sharing a letter are done together (A1 + A2)
  is_section_header?: boolean // true = visual section divider, not an exercise
}

export interface CoachAbbreviation {
  abbreviation: string  // UPPERCASE
  expansion: string
  sport_context?: string[]
}

// --- Week-by-week progression ---

/** Per-week exercise prescription entry (lives in progression_params JSONB) */
export interface ExerciseWeekEntry {
  week: number
  sets: string                  // "4" or "4,4,3,2" for descending
  reps: string                  // "6" or "6-8" for ranges
  intensity_percent?: number    // % 1RM
  rpe?: number
  rest_seconds?: number
  weight?: string
  notes?: string
  variation_name?: string | null  // null = use canonical name; "Half Squat" = override for this week
}

/** An exercise slot across the mesocycle (one entry per canonical exercise) */
export interface ExerciseSlot {
  order_index: number
  canonical_name: string          // Week 1 name — always the source of truth
  raw_name?: string               // Coach's original abbreviation
  category?: string
  superset_group?: string
  rest_seconds?: number
  notes?: string
  is_section_header?: boolean
  weeks: ExerciseWeekEntry[]
  has_variation: boolean          // true if any week has a variation_name
  variation_summary?: string      // "Back Squat -> Half Squat (wk 3+)"
  exercise_variation_review?: boolean  // true if >3 distinct names in slot
}

export interface CoachPhilosophy {
  id: string
  coach_id: string
  programs_analyzed: number
  last_analysis_at?: string
  next_analysis_threshold: number
  primary_periodization: string[]
  avg_mesocycle_length_weeks?: number
  typical_deload_frequency?: number
  volume_progression_pattern?: string
  intensity_distribution?: {
    low: number
    medium: number
    high: number
  }
  top_exercises?: Array<{
    name: string
    frequency: number
  }>
  movement_patterns?: {
    squat?: number
    hinge?: number
    push?: number
    pull?: number
    carry?: number
  }
  coaching_style_summary?: string
  recommendations?: string[]
  created_at: string
  updated_at: string
}
