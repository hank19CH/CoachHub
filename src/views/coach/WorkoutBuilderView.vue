<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { supabase } from '@/lib/supabase'
import type { Workout, Exercise, FavoriteExercise, ExerciseLibraryItem } from '@/types/database'
import type { SessionExercise } from '@/types/import'
import { trackEvent } from '@/utils/analytics'
import { exerciseLibraryService } from '@/services/exerciseLibrary'
import { planSessionsService } from '@/services/planSessions'
import { normalizeVideoUrl } from '@/utils/video'
import { supersetGroup, supersetLetter } from '../../../supabase/functions/_shared/planDelivery'
import { describeItems, isExercise } from '@/utils/sessionItems'
import LessonCard from '@/components/athlete/LessonCard.vue'
import LessonEditor, { type LessonInput } from '@/components/coach/LessonEditor.vue'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import Toast from '@/components/ui/Toast.vue'
import ExerciseLibrary from '@/components/planner/ExerciseLibrary.vue'

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()

// State
const workout = ref<Workout | null>(null)
const exercises = ref<Exercise[]>([])
const favorites = ref<FavoriteExercise[]>([])
const loading = ref(true)
const saving = ref(false)
const showExerciseModal = ref(false)
const showFavoritesPanel = ref(false)
const showExerciseLibrary = ref(false)

// --- Session Mode (Sprint 12.6) ---
// When sessionMode=true, exercises are stored in plan_sessions.session_data JSONB
// instead of the exercises table. No workouts record is created.
const isSessionMode = computed(() => route.query.sessionMode === 'true')
const sessionId = computed(() => route.query.sessionId as string | undefined)
const sessionExercises = ref<SessionExercise[]>([])
const sessionName = ref('') // editable session name
// Sprint 14: sessions written by the Block Modeler. Hand edits to them are pinned.
const sessionIsGenerated = ref(false)
const promotingToLibrary = ref(false)

// Session header fields (Sprint 9.3b)
const sessionType = ref('')
const sessionFocus = ref('')
const targetRpe = ref<number | null>(null)
const savingSession = ref(false)

const sessionTypes = [
  'strength', 'hypertrophy', 'power', 'speed', 'conditioning',
  'skills', 'technique', 'recovery', 'testing', 'mixed'
]
const sessionFocusOptions = [
  'upper_body', 'lower_body', 'full_body', 'push', 'pull',
  'posterior_chain', 'anterior_chain', 'core', 'sport_specific',
  'aerobic', 'anaerobic', 'mobility'
]

// Confirm dialog state
const showDeleteConfirm = ref(false)
const exerciseToDeleteId = ref<string | null>(null)
const deletingExercise = ref(false)

// Toast state
const toastMessage = ref('')
const toastType = ref<'success' | 'error'>('success')
const toastVisible = ref(false)

function showToast(message: string, type: 'success' | 'error' = 'success') {
  toastMessage.value = message
  toastType.value = type
  toastVisible.value = true
}

// Estimated session load (volume × intensity across exercises)
const estimatedLoad = computed(() => {
  let totalLoad = 0
  for (const ex of exercises.value) {
    if (!isExercise(ex)) continue
    const sets = parseInt(String(ex.sets || '0')) || 0
    const reps = parseInt(String(ex.reps || '0')) || 0
    const weight = ex.weight_kg || 0
    const intensity = ex.intensity_percent ? ex.intensity_percent / 100 : 1
    if (sets && reps && weight) {
      totalLoad += sets * reps * weight * intensity
    }
  }
  return Math.round(totalLoad)
})

// Exercise form state
const exerciseForm = ref({
  name: '',
  description: '',
  sets: '' as string,
  reps: '',
  weight_kg: null as number | null,
  duration_seconds: null as number | null,
  distance_meters: null as number | null,
  rpe: null as number | null,
  intensity_percent: null as number | null,
  target_time_seconds: null as number | null,
  rest_seconds: null as number | null,
  notes: '',
  video_url: '',
  // Sprint 9.3b enrichment fields
  intensity_prescription: '',
  tempo: '',
  superset_group: '',
})

/** Coerce empty strings to null for numeric DB columns */
function numOrNull(v: unknown): number | null {
  if (v === '' || v === null || v === undefined) return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

const editingExerciseId = ref<string | null>(null)
const errorMessage = ref('')

const workoutId = computed(() => route.params.id as string | undefined)
const isNewWorkout = computed(() => !workoutId.value || workoutId.value === 'new')

// Sprint 9: Plan session context (when building a session within a plan)
const planContext = computed(() => {
  const mode = route.query.mode as string
  if (mode !== 'plan-session') return null

  return {
    planId: route.query.planId as string,
    blockId: route.query.blockId as string,
    weekId: route.query.weekId as string,
    weekNumber: parseInt(route.query.weekNumber as string) || 1,
    dayIndex: parseInt(route.query.dayIndex as string),
    blockType: route.query.blockType as string,
    isDeload: route.query.isDeload === 'true',
  }
})

const isPlanSession = computed(() => planContext.value !== null)

// Handle back navigation
function handleBack() {
  if (isSessionMode.value && route.query.planId) {
    router.push(`/coach/planner/${route.query.planId}`)
  } else if (isPlanSession.value && planContext.value) {
    router.push(`/coach/planner/${planContext.value.planId}`)
  } else {
    router.push('/coach/workouts')
  }
}

onMounted(async () => {
  if (isSessionMode.value && sessionId.value) {
    // Session mode: load from plan_sessions.session_data
    await loadSessionData()
    await loadFavorites()
  } else {
    await Promise.all([loadWorkout(), loadFavorites()])
    await loadExercises()
  }
})

async function loadFavorites() {
  if (!authStore.user) return
  try {
    const { data } = await supabase
      .from('favorite_exercises')
      .select('*')
      .eq('coach_id', authStore.user.id)
      .order('exercise_name')
    favorites.value = data || []
  } catch (e) {
    console.error('Error loading favorites:', e)
  }
}

function isFavorite(name: string): boolean {
  return favorites.value.some(f => f.exercise_name.toLowerCase() === name.toLowerCase())
}

async function toggleFavorite(exercise: Exercise) {
  if (!authStore.user) return

  const existing = favorites.value.find(
    f => f.exercise_name.toLowerCase() === exercise.name.toLowerCase()
  )

  if (existing) {
    await supabase.from('favorite_exercises').delete().eq('id', existing.id)
    favorites.value = favorites.value.filter(f => f.id !== existing.id)
  } else {
    const defaults: Record<string, any> = {}
    if (exercise.sets) defaults.sets = exercise.sets
    if (exercise.reps) defaults.reps = exercise.reps
    if (exercise.weight_kg) defaults.weight_kg = exercise.weight_kg
    if (exercise.rest_seconds) defaults.rest_seconds = exercise.rest_seconds

    const { data } = (await (supabase
      .from('favorite_exercises') as any)
      .insert({
        coach_id: authStore.user.id,
        exercise_name: exercise.name,
        exercise_defaults: defaults,
      })
      .select()
      .single()) as { data: any }

    if (data) {
      favorites.value.push(data)
      trackEvent('exercise_favorited', { exercise_name: exercise.name })
    }
  }
}

// --- Session Mode helpers (Sprint 12.6) ---

async function loadSessionData() {
  if (!sessionId.value) return
  loading.value = true
  try {
    const session = await planSessionsService.getSessionById(sessionId.value)
    if (!session) {
      showToast('Session not found', 'error')
      handleBack()
      return
    }
    sessionName.value = session.session_name || 'Session'
    sessionIsGenerated.value = !!session.is_generated
    const data = session.session_data as any
    sessionExercises.value = Array.isArray(data) ? data : []

    // Convert sessionExercises → exercises format for display
    // IMPORTANT: Map ALL structured fields from session_data JSONB — do NOT hardcode null
    exercises.value = sessionExercises.value.map((se, i) => ({
      id: `session-${i}`,
      workout_id: '',
      name: se.name,
      raw_name: se.raw_name ?? undefined,  // coach shorthand alias
      description: se.description ?? null,
      order_index: se.order ?? i,
      sets: se.sets ?? null,
      reps: se.reps ?? null,
      weight_kg: se.weight ? parseSessionWeight(se.weight) : null,
      duration_seconds: se.duration_seconds ?? null,
      distance_meters: se.distance_meters ?? null,
      rpe: se.rpe ?? null,
      intensity_percent: se.load_percent ?? se.intensity_percent ?? null,
      rest_seconds: se.rest_seconds ?? null,
      target_time_seconds: se.target_time_seconds ?? null,
      notes: se.notes ?? null,
      video_url: se.video_url ?? null,
      intensity_prescription: se.intensity_prescription ?? null,
      is_section_header: se.is_section_header || false,
      is_lesson: se.is_lesson || false,
      tempo: se.tempo ?? null,
      superset_group: se.superset_group ?? null,
      category: se.category ?? null,
      created_at: '',
      updated_at: '',
      _src: se,  // original session_data row: carries engine fields + pin detection on save
    } as unknown as Exercise))
  } catch (e) {
    console.error('Error loading session data:', e)
    showToast('Failed to load session', 'error')
  } finally {
    loading.value = false
  }
}

function parseSessionWeight(w: string): number | null {
  if (!w) return null
  const match = w.match(/^([\d.]+)/)
  return match ? parseFloat(match[1]) : null
}

/** Prescription fields compared when deciding whether a generated cell was hand-edited. */
const PIN_FIELDS = ['name', 'sets', 'reps', 'distance_meters', 'duration_seconds', 'rest_seconds',
  'intensity_percent', 'weight', 'rpe', 'tempo', 'notes', 'description', 'video_url', 'intensity_prescription', 'target_time_seconds'] as const

function samePrescription(a: Record<string, any>, b: Record<string, any>): boolean {
  const norm = (v: unknown) => {
    if (v === null || v === undefined || v === '') return ''
    const n = parseFloat(String(v))
    return /^[\d.]+\s*(kg)?$/i.test(String(v).trim()) && Number.isFinite(n) ? String(n) : String(v).trim()
  }
  return PIN_FIELDS.every(k => {
    const av = k === 'intensity_percent' ? a.load_percent ?? a.intensity_percent : a[k]
    const bv = k === 'intensity_percent' ? b.load_percent ?? b.intensity_percent : b[k]
    return norm(av) === norm(bv)
  })
}

function exercisesToSessionData(): SessionExercise[] {
  return exercises.value.map((ex, i) => {
    const src = (ex as any)._src as Record<string, any> | undefined
    const row = toSessionRow(ex, i, src)
    // Block Modeler fields the builder doesn't edit — keep them, or regeneration loses the link to Week 1.
    if (src) {
      for (const k of ['progression', 'canonical_ref', 'pinned', 'channel']) {
        if (src[k] !== undefined) (row as any)[k] = src[k]
      }
    }
    // Lessons aren't generated, so there is nothing to protect them from
    if (sessionIsGenerated.value && !ex.is_lesson && (!src || !samePrescription(row, src))) (row as any).pinned = true
    return row
  })
}

function toSessionRow(ex: Exercise, i: number, src?: Record<string, any>): SessionExercise {
  return {
    order: ex.order_index ?? i,
    name: ex.name,
    raw_name: (ex as any).raw_name ?? src?.raw_name ?? undefined,
    sets: ex.sets ?? '',
    reps: ex.reps ?? undefined,
    distance_meters: ex.distance_meters ?? undefined,
    duration_seconds: ex.duration_seconds ?? undefined,
    rest_seconds: ex.rest_seconds ?? undefined,
    load_percent: ex.intensity_percent ?? undefined,
    intensity_percent: ex.intensity_percent ?? undefined,
    target_time_seconds: ex.target_time_seconds ?? undefined,
    weight: ex.weight_kg ? `${ex.weight_kg}kg` : undefined,
    rpe: ex.rpe ?? undefined,
    tempo: (ex as any).tempo ?? undefined,
    category: (ex as any).category ?? src?.category ?? undefined,
    notes: ex.notes ?? undefined,
    description: ex.description ?? undefined,
    video_url: ex.video_url ?? undefined,
    intensity_prescription: (ex as any).intensity_prescription ?? undefined,
    superset_group: (ex as any).superset_group ?? undefined,
    is_section_header: (ex as any).is_section_header || undefined,
    is_lesson: ex.is_lesson || undefined,
  }
}

async function saveSessionData() {
  if (!sessionId.value) return
  try {
    const data = exercisesToSessionData()
    await planSessionsService.updateSessionData(sessionId.value, data, sessionName.value || undefined)
  } catch (e) {
    console.error('Error saving session data:', e)
    throw e
  }
}

async function handlePromoteToLibrary() {
  if (!sessionId.value || !authStore.user) return
  promotingToLibrary.value = true
  try {
    // First save current exercise state
    await saveSessionData()

    const { workoutId: newWorkoutId } = await planSessionsService.promoteSessionToLibrary({
      planSessionId: sessionId.value,
      workoutName: sessionName.value || 'Session',
      coachId: authStore.user.id,
      sessionType: sessionType.value || undefined,
    })
    showToast('Saved to Workout Library')

    // Navigate to the promoted workout (now a real workout)
    router.replace({
      path: `/coach/workouts/${newWorkoutId}/edit`,
      query: {
        mode: 'plan-session',
        planId: route.query.planId,
        blockId: route.query.blockId,
        weekId: route.query.weekId,
      },
    })
  } catch (e) {
    console.error('Error promoting to library:', e)
    showToast(e instanceof Error ? e.message : 'Failed to save to library', 'error')
  } finally {
    promotingToLibrary.value = false
  }
}

function loadFromFavorite(fav: FavoriteExercise) {
  resetExerciseForm()
  exerciseForm.value.name = fav.exercise_name
  if (fav.exercise_defaults) {
    const d = fav.exercise_defaults
    if (d.sets) exerciseForm.value.sets = d.sets
    if (d.reps) exerciseForm.value.reps = d.reps
    if (d.weight_kg) exerciseForm.value.weight_kg = d.weight_kg
    if (d.rest_seconds) exerciseForm.value.rest_seconds = d.rest_seconds
  }
  editingExerciseId.value = null
  showFavoritesPanel.value = false
  showExerciseModal.value = true
}

async function loadWorkout() {
  if (!authStore.user) return

  // If creating new workout, create it first
  if (isNewWorkout.value) {
    try {
      const dayNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
      const defaultName = isPlanSession.value && planContext.value
        ? `${planContext.value.blockType || 'Session'} - ${dayNames[planContext.value.dayIndex]}`
        : 'New Workout'

      const { data, error } = (await (supabase
        .from('workouts') as any)
        .insert({
          coach_id: authStore.user.id,
          name: defaultName,
          description: isPlanSession.value ? `Week ${planContext.value?.weekNumber || 1} – Day ${(planContext.value?.dayIndex || 0) + 1}` : '',
          session_type: planContext.value?.blockType || null,
        })
        .select()
        .single()) as { data: any; error: any }

      if (error) throw error
      workout.value = data

      // If this is a plan session, create the plan_session link
      if (isPlanSession.value && planContext.value) {
        try {
          const { planSessionsService } = await import('@/services/planSessions')
          await planSessionsService.createPlanSession({
            block_week_id: planContext.value.weekId,
            day_of_week: planContext.value.dayIndex,
            workout_id: data.id,
            order_index: 0,
          })
        } catch (linkError: any) {
          // If duplicate key error, a session already exists for this day - that's ok
          if (!linkError.message?.includes('duplicate key')) {
            throw linkError
          }
          console.log('Session link already exists for this day')
        }
      }

      // Update route to use the new workout ID
      router.replace({
        path: `/coach/workouts/${data.id}/edit`,
        query: route.query, // Preserve plan context
      })
    } catch (e) {
      console.error('Error creating workout:', e)
      showToast('Failed to create workout', 'error')
      router.push('/coach/workouts')
    } finally {
      loading.value = false
    }
    return
  }

  // Load existing workout
  try {
    const { data, error } = await supabase
      .from('workouts')
      .select('*')
      .eq('id', workoutId.value)
      .eq('coach_id', authStore.user.id)
      .single()

    if (error) throw error
    workout.value = data

    // Load session-level metadata from workout
    if (data) {
      sessionType.value = (data as any).session_type || ''
      sessionFocus.value = (data as any).session_focus?.[0] ?? '' // a list in the database, one choice here
      targetRpe.value = (data as any).target_rpe || null
    }
  } catch (e) {
    console.error('Error loading workout:', e)
    router.push('/coach/workouts')
  } finally {
    loading.value = false
  }
}

const title = computed({
  get: () => (isSessionMode.value ? sessionName.value : workout.value?.name) ?? '',
  set: v => {
    if (isSessionMode.value) sessionName.value = v
    else if (workout.value) workout.value.name = v
  },
})

async function saveTitle() {
  title.value = title.value.trim() || (isSessionMode.value ? 'Session' : 'New Workout')
  try {
    if (isSessionMode.value) {
      await saveSessionData()
    } else {
      const { error } = await (supabase.from('workouts') as any).update({ name: title.value }).eq('id', workoutId.value)
      if (error) throw error
    }
    showToast('Name saved')
  } catch (e) {
    console.error('Error saving name:', e)
    showToast('The name was not saved. Try again.', 'error')
  }
}

async function saveSessionMeta() {
  if (!workout.value) return
  savingSession.value = true
  try {
    const { error } = (await (supabase
      .from('workouts') as any)
      .update({
        session_type: sessionType.value || null,
        session_focus: sessionFocus.value ? [sessionFocus.value] : [],
        target_rpe: targetRpe.value || null,
      })
      .eq('id', workoutId.value)) as { error: any }

    if (error) throw error
    showToast('Session info saved')
  } catch (e) {
    console.error('Error saving session meta:', e)
    showToast('Failed to save session info', 'error')
  } finally {
    savingSession.value = false
  }
}

function handleLibrarySelect(item: ExerciseLibraryItem) {
  // Pre-fill exercise form from library item
  resetExerciseForm()
  exerciseForm.value.name = item.name
  exerciseForm.value.description = item.cues || ''
  exerciseForm.value.video_url = item.video_url || ''
  editingExerciseId.value = null
  showExerciseLibrary.value = false
  showExerciseModal.value = true
}

async function loadExercises() {
  // Don't try to load exercises for new workouts (workoutId is 'new')
  if (isNewWorkout.value || !workout.value) {
    exercises.value = []
    return
  }

  try {
    const { data, error } = await supabase
      .from('exercises')
      .select('*')
      .eq('workout_id', workoutId.value)
      .order('order_index')

    if (error) throw error
    exercises.value = data || []
  } catch (e) {
    console.error('Error loading exercises:', e)
  }
}

function openExerciseModal() {
  resetExerciseForm()
  editingExerciseId.value = null
  showExerciseModal.value = true
}

function editExercise(exercise: Exercise) {
  exerciseForm.value = {
    name: exercise.name,
    description: exercise.description || '',
    sets: exercise.sets || '',
    reps: exercise.reps || '',
    weight_kg: exercise.weight_kg,
    duration_seconds: exercise.duration_seconds,
    distance_meters: exercise.distance_meters,
    rpe: exercise.rpe,
    intensity_percent: exercise.intensity_percent,
    target_time_seconds: exercise.target_time_seconds,
    rest_seconds: exercise.rest_seconds,
    notes: exercise.notes || '',
    video_url: exercise.video_url || '',
    intensity_prescription: (exercise as any).intensity_prescription || '',
    tempo: (exercise as any).tempo || '',
    superset_group: supersetLetter((exercise as any).superset_group),
  }
  editingExerciseId.value = exercise.id
  showExerciseModal.value = true
}

function resetExerciseForm() {
  exerciseForm.value = {
    name: '',
    description: '',
    sets: '',
    reps: '',
    weight_kg: null,
    duration_seconds: null,
    distance_meters: null,
    rpe: null,
    intensity_percent: null,
    target_time_seconds: null,
    rest_seconds: null,
    notes: '',
    video_url: '',
    intensity_prescription: '',
    tempo: '',
    superset_group: '',
  }
  errorMessage.value = ''
}

function closeExerciseModal() {
  showExerciseModal.value = false
  resetExerciseForm()
  editingExerciseId.value = null
}

async function saveExercise() {
  if (!exerciseForm.value.name) {
    errorMessage.value = 'Exercise name is required'
    return
  }

  // Validate numeric fields are not negative
  const numericChecks: { label: string; val: unknown }[] = [
    { label: 'Weight', val: exerciseForm.value.weight_kg },
    { label: 'Duration', val: exerciseForm.value.duration_seconds },
    { label: 'Distance', val: exerciseForm.value.distance_meters },
    { label: 'Intensity', val: exerciseForm.value.intensity_percent },
    { label: 'Target time', val: exerciseForm.value.target_time_seconds },
    { label: 'Rest', val: exerciseForm.value.rest_seconds },
  ]
  for (const { label, val } of numericChecks) {
    if (val !== null && val !== undefined && val !== '' && Number(val) < 0) {
      errorMessage.value = `${label} cannot be negative`
      return
    }
  }
  if (exerciseForm.value.rpe !== null && exerciseForm.value.rpe !== undefined && exerciseForm.value.rpe !== '') {
    const rpe = Number(exerciseForm.value.rpe)
    if (rpe < 1 || rpe > 10) {
      errorMessage.value = 'RPE must be between 1 and 10'
      return
    }
  }

  if (exerciseForm.value.video_url?.trim() && !normalizeVideoUrl(exerciseForm.value.video_url)) {
    errorMessage.value = "That video link can't be read. Paste the full address, starting with https://."
    return
  }

  if (exerciseForm.value.superset_group && !supersetGroup(exerciseForm.value.superset_group)) {
    errorMessage.value = 'Use one letter for a superset, such as A.'
    return
  }

  try {
    saving.value = true
    errorMessage.value = ''

    if (isSessionMode.value) {
      // Session mode: update local exercises array, then persist to session_data JSONB
      const newExercise: Exercise = {
        id: editingExerciseId.value || `session-${Date.now()}`,
        workout_id: '',
        name: exerciseForm.value.name,
        description: exerciseForm.value.description || null,
        order_index: exercises.value.length,
        sets: exerciseForm.value.sets,
        reps: exerciseForm.value.reps || null,
        weight_kg: exerciseForm.value.weight_kg,
        duration_seconds: exerciseForm.value.duration_seconds,
        distance_meters: exerciseForm.value.distance_meters,
        rpe: exerciseForm.value.rpe,
        intensity_percent: exerciseForm.value.intensity_percent,
        target_time_seconds: exerciseForm.value.target_time_seconds,
        rest_seconds: exerciseForm.value.rest_seconds,
        notes: exerciseForm.value.notes || null,
        video_url: normalizeVideoUrl(exerciseForm.value.video_url),
        created_at: '',
        updated_at: '',
      } as Exercise
      // Attach extra fields
      ;(newExercise as any).intensity_prescription = exerciseForm.value.intensity_prescription || null
      ;(newExercise as any).tempo = exerciseForm.value.tempo || null
      ;(newExercise as any).superset_group = supersetLetter(exerciseForm.value.superset_group) || null

      if (editingExerciseId.value) {
        const idx = exercises.value.findIndex(e => e.id === editingExerciseId.value)
        if (idx >= 0) {
          newExercise.order_index = exercises.value[idx].order_index
          ;(newExercise as any)._src = (exercises.value[idx] as any)._src
          exercises.value[idx] = newExercise
        }
      } else {
        exercises.value.push(newExercise)
      }

      // Persist to session_data
      await saveSessionData()
      closeExerciseModal()
    } else {
      // Standard mode: save to exercises table
      if (editingExerciseId.value) {
        // Update existing exercise
        const { error } = (await (supabase
          .from('exercises') as any)
          .update({
            name: exerciseForm.value.name,
            description: exerciseForm.value.description || null,
            sets: exerciseForm.value.sets?.toString().trim() || null,
            reps: exerciseForm.value.reps || null,
            weight_kg: numOrNull(exerciseForm.value.weight_kg),
            duration_seconds: numOrNull(exerciseForm.value.duration_seconds),
            distance_meters: numOrNull(exerciseForm.value.distance_meters),
            rpe: numOrNull(exerciseForm.value.rpe),
            intensity_percent: numOrNull(exerciseForm.value.intensity_percent),
            target_time_seconds: numOrNull(exerciseForm.value.target_time_seconds),
            rest_seconds: numOrNull(exerciseForm.value.rest_seconds),
            notes: exerciseForm.value.notes || null,
            video_url: normalizeVideoUrl(exerciseForm.value.video_url),
            intensity_prescription: exerciseForm.value.intensity_prescription || null,
            tempo: exerciseForm.value.tempo || null,
            superset_group: supersetGroup(exerciseForm.value.superset_group),
          })
          .eq('id', editingExerciseId.value)) as { error: any }

        if (error) throw error
      } else {
        // Create new exercise
        const { error } = (await (supabase
          .from('exercises') as any)
          .insert({
            workout_id: workoutId.value,
            name: exerciseForm.value.name,
            description: exerciseForm.value.description || null,
            order_index: exercises.value.length,
            sets: exerciseForm.value.sets?.toString().trim() || null,
            reps: exerciseForm.value.reps || null,
            weight_kg: numOrNull(exerciseForm.value.weight_kg),
            duration_seconds: numOrNull(exerciseForm.value.duration_seconds),
            distance_meters: numOrNull(exerciseForm.value.distance_meters),
            rpe: numOrNull(exerciseForm.value.rpe),
            intensity_percent: numOrNull(exerciseForm.value.intensity_percent),
            target_time_seconds: numOrNull(exerciseForm.value.target_time_seconds),
            rest_seconds: numOrNull(exerciseForm.value.rest_seconds),
            notes: exerciseForm.value.notes || null,
            video_url: normalizeVideoUrl(exerciseForm.value.video_url),
            intensity_prescription: exerciseForm.value.intensity_prescription || null,
            tempo: exerciseForm.value.tempo || null,
            superset_group: supersetGroup(exerciseForm.value.superset_group),
          })) as { error: any }

        if (error) throw error
      }

      await loadExercises()
      closeExerciseModal()
    }
  } catch (e) {
    console.error('Error saving exercise:', e)
    errorMessage.value = e instanceof Error ? e.message : 'Failed to save exercise'
  } finally {
    saving.value = false
  }
}

function confirmDeleteExercise(exerciseId: string) {
  exerciseToDeleteId.value = exerciseId
  showDeleteConfirm.value = true
}

async function handleDeleteExercise() {
  if (!exerciseToDeleteId.value) return
  deletingExercise.value = true

  try {
    if (isSessionMode.value) {
      // Session mode: remove from local array and persist
      exercises.value = exercises.value.filter(e => e.id !== exerciseToDeleteId.value)
      await saveSessionData()
      showDeleteConfirm.value = false
      exerciseToDeleteId.value = null
      showToast('Deleted')
    } else {
      const { error } = await supabase
        .from('exercises')
        .delete()
        .eq('id', exerciseToDeleteId.value)

      if (error) throw error
      showDeleteConfirm.value = false
      exerciseToDeleteId.value = null
      await loadExercises()
      showToast('Deleted')
    }
  } catch (e) {
    console.error('Error deleting exercise:', e)
    showToast('It was not deleted. Try again.', 'error')
  } finally {
    deletingExercise.value = false
  }
}

function formatExerciseDetails(exercise: Exercise): string {
  if ((exercise as any).is_section_header) return ''
  const parts: string[] = []

  if (exercise.sets) parts.push(`${exercise.sets} sets`)
  if (exercise.reps) parts.push(`${exercise.reps} reps`)
  if (exercise.weight_kg) parts.push(`${exercise.weight_kg}kg`)
  if (exercise.duration_seconds) {
    const mins = Math.floor(exercise.duration_seconds / 60)
    const secs = exercise.duration_seconds % 60
    parts.push(secs > 0 ? `${mins}:${secs.toString().padStart(2, '0')}` : `${mins}min`)
  }
  if (exercise.distance_meters) parts.push(`${exercise.distance_meters}m`)
  if (exercise.rpe) parts.push(`RPE ${exercise.rpe}`)
  if (exercise.intensity_percent) parts.push(`${exercise.intensity_percent}%`)
  const exAny = exercise as any
  if (exAny.intensity_prescription) parts.push(exAny.intensity_prescription)
  if (exAny.tempo) parts.push(`@${exAny.tempo}`)

  return parts.length > 0 ? parts.join(' • ') : 'No parameters set'
}

function getSupersetsMap(): Map<string, Exercise[]> {
  const map = new Map<string, Exercise[]>()
  for (const ex of exercises.value) {
    const group = supersetLetter((ex as any).superset_group)
    if (group) {
      if (!map.has(group)) map.set(group, [])
      map.get(group)!.push(ex)
    }
  }
  return map
}

function getSupersetLabel(exercise: Exercise): string | null {
  const group = supersetLetter((exercise as any).superset_group)
  if (!group) return null
  const map = getSupersetsMap()
  const members = map.get(group)
  if (!members || members.length < 2) return null
  return group
}

function formatTime(seconds: number | null): string {
  if (!seconds) return ''
  const mins = Math.floor(seconds / 60)
  const secs = seconds % 60
  return `${mins}:${secs.toString().padStart(2, '0')}`
}

// Section headers — visual dividers between exercise groups
async function addSectionHeader() {
  const name = prompt('Section name (e.g. Warm-Up, Main Set, Cool-Down):')
  if (!name?.trim()) return

  if (isSessionMode.value) {
    exercises.value.push({
      id: `section-${Date.now()}`,
      workout_id: '',
      name: name.trim(),
      description: null,
      order_index: exercises.value.length,
      sets: null,
      reps: null,
      weight_kg: null,
      duration_seconds: null,
      distance_meters: null,
      rpe: null,
      intensity_percent: null,
      target_time_seconds: null,
      rest_seconds: null,
      notes: null,
      video_url: null,
      is_section_header: true,
      created_at: '',
      updated_at: '',
    } as any)
    await saveSessionData()
    showToast(`Section "${name.trim()}" added`)
  } else {
    try {
      await (supabase as any).from('exercises').insert({
        workout_id: workoutId.value,
        name: name.trim(),
        order_index: exercises.value.length,
        is_section_header: true,
      })
      await loadExercises()
      showToast(`Section "${name.trim()}" added`)
    } catch (e) {
      console.error('Error adding section header:', e)
      showToast('Failed to add section', 'error')
    }
  }
}

// Videos and lessons the athlete ticks off
const showLessonEditor = ref(false)
const editingLesson = ref<Exercise | null>(null)

function openLessonEditor(lesson: Exercise | null = null) {
  editingLesson.value = lesson
  errorMessage.value = ''
  showLessonEditor.value = true
}

async function saveLesson({ place, ...fields }: LessonInput) {
  saving.value = true
  errorMessage.value = ''
  const before = exercises.value
  try {
    const editing = editingLesson.value
    const orders = before.map(e => e.order_index)
    if (isSessionMode.value) {
      const lesson = editing
        ? { ...editing, ...fields }
        : { ...fields, id: `lesson-${Date.now()}`, is_lesson: true, order_index: Math.max(-1, ...orders) + 1 } as Exercise
      exercises.value = editing
        ? before.map(e => (e.id === editing.id ? lesson : e))
        : place === 'start' ? [lesson, ...before] : [...before, lesson]
      await saveSessionData()
    } else {
      const table = supabase.from('exercises') as any
      const { error } = await (editing
        ? table.update(fields).eq('id', editing.id)
        : table.insert({
            ...fields,
            workout_id: workoutId.value,
            is_lesson: true,
            order_index: place === 'start' ? Math.min(0, ...orders) - 1 : Math.max(-1, ...orders) + 1,
          }))
      if (error) throw error
      await loadExercises()
    }
    showLessonEditor.value = false
    showToast(editing ? 'Lesson saved' : 'Lesson added')
  } catch (e) {
    console.error('Error saving lesson:', e)
    exercises.value = before
    errorMessage.value = 'The lesson was not saved. Check your connection and try again.'
  } finally {
    saving.value = false
  }
}

/** Move a lesson one place up or down the session */
async function moveLesson(index: number, by: -1 | 1) {
  const before = exercises.value
  const moved = [...before]
  moved.splice(index + by, 0, ...moved.splice(index, 1))
  exercises.value = moved
  saving.value = true
  try {
    if (isSessionMode.value) {
      await saveSessionData()
    } else {
      const results = await Promise.all(moved.flatMap((e, i) => e.order_index === i ? []
        : [(supabase.from('exercises') as any).update({ order_index: i }).eq('id', e.id)]))
      const failed = results.find(r => r.error)
      if (failed) throw failed.error
      exercises.value = moved.map((e, i) => ({ ...e, order_index: i }))
    }
  } catch (e) {
    console.error('Error moving lesson:', e)
    showToast('The lesson was not moved. Try again.', 'error')
    if (isSessionMode.value) exercises.value = before
    else await loadExercises()
  } finally {
    saving.value = false
  }
}

/** Get exercise number skipping section headers and lessons */
function getExerciseNumber(index: number): number {
  let num = 0
  for (let i = 0; i <= index; i++) {
    if (isExercise(exercises.value[i]!)) num++
  }
  return num
}

// Preview modal
const showPreview = ref(false)

// What the athlete works through: exercises and lessons
const itemCount = computed(() => exercises.value.filter(ex => !(ex as any).is_section_header).length)
</script>

<template>
  <div class="pb-20">
    <!-- Header -->
    <div class="sticky top-0 z-10 bg-white border-b border-feed-border px-4 py-3">
      <div class="flex items-center gap-3">
        <button
          @click="handleBack"
          class="p-2 hover:bg-gray-100 rounded-lg -ml-2"
        >
          <svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
            <path stroke-linecap="round" stroke-linejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <div class="flex-1 min-w-0">
          <input
            v-model="title"
            type="text"
            maxlength="120"
            aria-label="Name"
            class="w-full -ml-2 px-2 py-0.5 rounded-lg border border-transparent hover:border-gray-300 focus:border-summit-500 focus:outline-none font-display text-lg font-bold text-gray-900 truncate"
            @change="saveTitle"
          />
          <p class="text-sm text-gray-500">{{ describeItems(exercises) }}</p>
        </div>
        <!-- Preview button -->
        <button
          v-if="exercises.length > 0"
          @click="showPreview = true"
          class="p-2 hover:bg-gray-100 rounded-lg"
          title="Preview as athlete"
        >
          <svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5 text-gray-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
            <path stroke-linecap="round" stroke-linejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
            <path stroke-linecap="round" stroke-linejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
          </svg>
        </button>
        <!-- Save to Library button (session mode only) -->
        <button
          v-if="isSessionMode"
          @click="handlePromoteToLibrary"
          :disabled="promotingToLibrary || exercises.length === 0"
          class="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors
                 bg-summit-100 text-summit-700 hover:bg-summit-200 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <svg class="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 20 20">
            <path d="M5 4a2 2 0 012-2h6a2 2 0 012 2v14l-5-2.5L5 18V4z" />
          </svg>
          {{ promotingToLibrary ? 'Saving...' : 'To Library' }}
        </button>
      </div>
    </div>

    <!-- Loading state -->
    <div v-if="loading" class="p-6">
      <div class="space-y-4">
        <div v-for="i in 3" :key="i" class="animate-pulse">
          <div class="p-4 bg-gray-50 rounded-xl">
            <div class="h-5 bg-gray-200 rounded w-3/4 mb-2"></div>
            <div class="h-4 bg-gray-200 rounded w-1/2"></div>
          </div>
        </div>
      </div>
    </div>

    <!-- Content -->
    <div v-else class="p-4 md:flex md:gap-6 md:p-6">
    <!-- Left Panel: Exercise List -->
    <div class="space-y-4 md:flex-[4] md:min-w-0">
      <!-- Session mode banner -->
      <div v-if="isSessionMode" class="bg-summit-50 border border-summit-200 rounded-xl p-3">
        <div class="flex items-center gap-2 text-sm">
          <svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4 text-summit-600 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
            <path stroke-linecap="round" stroke-linejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
          </svg>
          <span class="font-semibold text-summit-900">Plan Session</span>
          <span class="text-summit-700">Exercises auto-save to plan</span>
        </div>
      </div>

      <!-- Plan context banner (legacy mode) -->
      <div v-else-if="isPlanSession && planContext" class="bg-summit-50 border border-summit-200 rounded-xl p-3">
        <div class="flex items-center gap-2 text-sm">
          <svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4 text-summit-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
            <path stroke-linecap="round" stroke-linejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
          </svg>
          <span class="font-semibold text-summit-900">Plan Session</span>
          <span class="text-summit-700">
            {{ planContext.blockType || 'Session' }} · Day {{ planContext.dayIndex + 1 }}
            <span v-if="planContext.isDeload" class="ml-1 text-indigo-600 font-medium">· Deload Week</span>
          </span>
        </div>
      </div>

      <!-- Workout info card -->
      <div v-if="workout?.description" class="card p-4">
        <p class="text-sm text-gray-700">{{ workout.description }}</p>
      </div>

      <!-- Session Metadata Panel (Sprint 9.3b) — hidden in session mode (no workouts record) -->
      <div v-if="!isSessionMode" class="card p-4 border-l-4 border-l-summit-600">
        <div class="flex items-center justify-between mb-3">
          <h3 class="text-sm font-bold text-gray-900">Session Details</h3>
          <button
            @click="saveSessionMeta"
            :disabled="savingSession"
            class="text-xs font-semibold text-summit-600 hover:text-summit-700"
          >
            {{ savingSession ? 'Saving...' : 'Save' }}
          </button>
        </div>
        <div class="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <!-- Session Type -->
          <div>
            <label class="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1 block">Type</label>
            <select v-model="sessionType" class="input text-sm py-1.5">
              <option value="">Not set</option>
              <option v-for="t in sessionTypes" :key="t" :value="t">
                {{ t.charAt(0).toUpperCase() + t.slice(1) }}
              </option>
            </select>
          </div>
          <!-- Session Focus -->
          <div>
            <label class="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1 block">Focus</label>
            <select v-model="sessionFocus" class="input text-sm py-1.5">
              <option value="">Not set</option>
              <option v-for="f in sessionFocusOptions" :key="f" :value="f">
                {{ f.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) }}
              </option>
            </select>
          </div>
          <!-- Target RPE -->
          <div>
            <label class="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1 block">Target RPE</label>
            <input
              v-model.number="targetRpe"
              type="number"
              min="1"
              max="10"
              step="0.5"
              placeholder="7"
              class="input text-sm py-1.5"
            />
          </div>
        </div>
        <!-- Estimated Load -->
        <div v-if="estimatedLoad > 0" class="mt-3 pt-3 border-t border-gray-100 flex items-center justify-between">
          <span class="text-[10px] font-bold uppercase tracking-wider text-gray-400">Est. Session Load</span>
          <span class="text-sm font-bold text-summit-700">{{ estimatedLoad.toLocaleString() }} kg</span>
        </div>
      </div>

      <!-- Empty state -->
      <div v-if="exercises.length === 0" class="text-center py-8">
        <div class="w-16 h-16 mx-auto mb-4 bg-summit-100 rounded-full flex items-center justify-center">
          <svg xmlns="http://www.w3.org/2000/svg" class="w-8 h-8 text-summit-700" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
            <path stroke-linecap="round" stroke-linejoin="round" d="M12 6v6m0 0v6m0-6h6m-6 0H6" />
          </svg>
        </div>
        <h3 class="font-semibold text-gray-900 mb-1">No exercises yet</h3>
        <p class="text-sm text-gray-600 mb-4">Add exercises to build your workout</p>
        <button
          @click="openExerciseModal"
          class="btn-primary"
        >
          Add First Exercise
        </button>
        <button class="block mx-auto mt-3 min-h-[44px] px-3 text-sm font-semibold text-summit-700" @click="openLessonEditor()">
          Add a video or lesson
        </button>
      </div>

      <!-- Exercises list -->
      <div v-else class="space-y-3">
        <template v-for="(exercise, index) in exercises" :key="exercise.id">
          <!-- Section Header -->
          <div
            v-if="(exercise as any).is_section_header"
            class="flex items-center gap-3 py-1 px-1"
          >
            <div class="flex-1 border-b-2 border-gray-300"></div>
            <span class="text-xs font-bold uppercase tracking-wider text-gray-500 whitespace-nowrap">
              {{ exercise.name }}
            </span>
            <div class="flex-1 border-b-2 border-gray-300"></div>
            <button
              @click="confirmDeleteExercise(exercise.id)"
              class="p-1 hover:bg-red-100 rounded text-gray-400 hover:text-red-600 transition-colors"
              title="Remove section"
            >
              <svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          <!-- Video or lesson -->
          <div v-else-if="exercise.is_lesson" class="card p-4 border-l-4 border-l-summit-600">
            <p class="text-sm font-semibold text-summit-700">Lesson</p>
            <h3 class="font-semibold text-gray-900 break-words">{{ exercise.name }}</h3>
            <p class="mt-1 text-sm text-gray-600 line-clamp-2 break-words">
              {{ [exercise.video_url && 'Video', exercise.description].filter(Boolean).join(' · ') }}
            </p>
            <div class="mt-2 -ml-2 flex flex-wrap text-sm font-semibold text-gray-700">
              <button class="min-h-[44px] px-2 hover:text-summit-700" @click="openLessonEditor(exercise)">Edit</button>
              <button class="min-h-[44px] px-2 hover:text-summit-700 disabled:opacity-40" :disabled="index === 0 || saving" @click="moveLesson(index, -1)">Move up</button>
              <button class="min-h-[44px] px-2 hover:text-summit-700 disabled:opacity-40" :disabled="index === exercises.length - 1 || saving" @click="moveLesson(index, 1)">Move down</button>
              <button class="min-h-[44px] px-2 text-red-700" @click="confirmDeleteExercise(exercise.id)">Delete</button>
            </div>
          </div>

          <!-- Regular Exercise Card -->
          <div v-else class="card p-4">
          <div class="flex items-start gap-3">
            <!-- Order number -->
            <div class="w-8 h-8 rounded-full bg-summit-100 text-summit-700 font-bold flex items-center justify-center flex-shrink-0 text-sm">
              {{ getExerciseNumber(index) }}
            </div>

            <!-- Exercise info -->
            <div class="flex-1 min-w-0">
              <div class="flex items-center gap-2 mb-1">
                <h3 class="font-semibold text-gray-900" :title="(exercise as any).raw_name ? exercise.name : undefined">
                  {{ (exercise as any).raw_name || exercise.name }}
                </h3>
                <span
                  v-if="(exercise as any).raw_name"
                  class="text-[10px] font-medium px-1.5 py-0.5 rounded bg-amber-50 text-amber-600"
                  :title="'Full name: ' + exercise.name"
                >alias</span>
                <span
                  v-if="getSupersetLabel(exercise)"
                  class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-purple-100 text-purple-700"
                >
                  {{ getSupersetLabel(exercise) }}
                </span>
              </div>
              <p v-if="exercise.description" class="text-sm text-gray-600 mb-2">
                {{ exercise.description }}
              </p>
              <p class="text-sm text-gray-500">
                {{ formatExerciseDetails(exercise) }}
              </p>
              <p v-if="exercise.rest_seconds" class="text-xs text-gray-500 mt-1">
                Rest: {{ formatTime(exercise.rest_seconds) }}
              </p>
            </div>

            <!-- Actions -->
            <div class="flex gap-1 flex-shrink-0">
              <button
                @click="toggleFavorite(exercise)"
                class="p-2 hover:bg-yellow-50 rounded-lg"
                :title="isFavorite(exercise.name) ? 'Remove from favorites' : 'Add to favorites'"
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  class="w-5 h-5"
                  :class="isFavorite(exercise.name) ? 'text-yellow-400 fill-current' : 'text-gray-400'"
                  viewBox="0 0 20 20"
                  fill="currentColor"
                >
                  <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
                </svg>
              </button>
              <button
                @click="editExercise(exercise)"
                class="p-2 hover:bg-gray-100 rounded-lg"
                title="Edit"
              >
                <svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5 text-gray-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                </svg>
              </button>
              <button
                @click="confirmDeleteExercise(exercise.id)"
                class="p-2 hover:bg-red-100 rounded-lg"
                title="Delete"
              >
                <svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5 text-red-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                </svg>
              </button>
            </div>
          </div>
          </div>
        </template>

        <!-- Favorites panel -->
        <div v-if="showFavoritesPanel && favorites.length > 0" class="bg-yellow-50 border border-yellow-200 rounded-xl p-4">
          <div class="flex items-center justify-between mb-3">
            <h3 class="font-semibold text-gray-900 text-sm">Favorite Exercises</h3>
            <button @click="showFavoritesPanel = false" class="text-gray-400 hover:text-gray-600">
              <svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
          <div class="space-y-2">
            <button
              v-for="fav in favorites"
              :key="fav.id"
              @click="loadFromFavorite(fav)"
              class="w-full text-left px-3 py-2 bg-white rounded-lg hover:bg-yellow-100 transition-colors flex items-center gap-2"
            >
              <svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4 text-yellow-400 fill-current flex-shrink-0" viewBox="0 0 20 20">
                <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
              </svg>
              <span class="font-medium text-sm text-gray-900">{{ fav.exercise_name }}</span>
            </button>
          </div>
        </div>

        <!-- Add buttons -->
        <div class="flex gap-3">
          <button
            @click="openExerciseModal"
            class="flex-1 p-4 border-2 border-dashed border-gray-300 rounded-xl hover:border-summit-500 hover:bg-summit-50 transition-colors text-gray-600 hover:text-summit-700 font-medium"
          >
            <svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5 mx-auto mb-1" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
              <path stroke-linecap="round" stroke-linejoin="round" d="M12 6v6m0 0v6m0-6h6m-6 0H6" />
            </svg>
            Custom
          </button>
          <button
            @click="showExerciseLibrary = true"
            class="flex-1 p-4 border-2 border-dashed border-emerald-300 rounded-xl hover:border-emerald-500 hover:bg-emerald-50 transition-colors text-emerald-600 hover:text-emerald-700 font-medium"
          >
            <svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5 mx-auto mb-1" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.5">
              <path stroke-linecap="round" stroke-linejoin="round" d="M12 6.042A8.967 8.967 0 006 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 016 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 016-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0018 18a8.967 8.967 0 00-6 2.292m0-14.25v14.25" />
            </svg>
            Library
          </button>
          <button
            v-if="favorites.length > 0"
            @click="showFavoritesPanel = !showFavoritesPanel"
            class="p-4 border-2 border-dashed border-yellow-300 rounded-xl hover:border-yellow-500 hover:bg-yellow-50 transition-colors text-yellow-600 hover:text-yellow-700 font-medium"
            title="Add from favorites"
          >
            <svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5 mx-auto mb-1 fill-current" viewBox="0 0 20 20">
              <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
            </svg>
            Favs
          </button>
          <button
            @click="addSectionHeader"
            class="p-4 border-2 border-dashed border-gray-300 rounded-xl hover:border-gray-500 hover:bg-gray-50 transition-colors text-gray-500 hover:text-gray-700 font-medium"
            title="Add section divider"
          >
            <svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5 mx-auto mb-1" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
              <path stroke-linecap="round" stroke-linejoin="round" d="M4 6h16M4 12h16M4 18h7" />
            </svg>
            Section
          </button>
        </div>
        <button
          class="w-full min-h-[44px] p-3 border-2 border-dashed border-summit-300 rounded-xl hover:border-summit-500 hover:bg-summit-50 transition-colors text-summit-700 font-medium"
          @click="openLessonEditor()"
        >
          Add a video or lesson
        </button>
      </div>
    </div><!-- /left panel -->

    <!-- Right Panel: Desktop inline exercise editor (md: only) -->
    <div class="hidden md:block md:flex-[6] md:min-w-0">
      <div v-if="showExerciseModal" class="bg-white rounded-xl border border-gray-200 shadow-sm sticky top-20 overflow-y-auto max-h-[calc(100vh-120px)]">
        <!-- Header -->
        <div class="p-4 border-b border-gray-100 flex items-center justify-between">
          <h2 class="font-semibold text-base text-gray-900">
            {{ editingExerciseId ? 'Edit Exercise' : 'Add Exercise' }}
          </h2>
          <button @click="closeExerciseModal" class="p-1.5 hover:bg-gray-100 rounded-lg">
            <svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
              <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <!-- Form -->
        <div class="p-4 space-y-4">

          <div>
            <label class="label">Exercise Name *</label>
            <input v-model="exerciseForm.name" type="text" placeholder="e.g., Back Squat" class="input" required />
          </div>

          <div>
            <label class="label">Description / Instructions</label>
            <textarea v-model="exerciseForm.description" rows="2" placeholder="Brief instructions or notes..." class="input resize-none"></textarea>
          </div>

          <div class="grid grid-cols-2 gap-4">
            <div>
              <label class="label">Sets</label>
              <input v-model="exerciseForm.sets" type="text" inputmode="numeric" placeholder="3 or 3-4" class="input" />
            </div>
            <div>
              <label class="label">Reps</label>
              <input v-model="exerciseForm.reps" type="text" placeholder="8-10" class="input" />
            </div>
            <div>
              <label class="label">%1RM</label>
              <input v-model.number="exerciseForm.intensity_percent" type="number" min="0" max="110" step="0.5" placeholder="75" class="input" />
            </div>
            <div>
              <label class="label">RPE</label>
              <input v-model.number="exerciseForm.rpe" type="number" min="1" max="10" step="0.5" placeholder="8" class="input" />
            </div>
            <div>
              <label class="label">Weight (kg)</label>
              <input v-model.number="exerciseForm.weight_kg" type="number" min="0" step="0.5" placeholder="60" class="input" />
            </div>
            <div>
              <label class="label">Rest (sec)</label>
              <input v-model.number="exerciseForm.rest_seconds" type="number" min="0" step="5" placeholder="180" class="input" />
            </div>
          </div>

          <div class="grid grid-cols-2 gap-4">
            <div>
              <label class="label">Duration (sec)</label>
              <input v-model.number="exerciseForm.duration_seconds" type="number" min="0" placeholder="30" class="input" />
            </div>
            <div>
              <label class="label">Distance (m)</label>
              <input v-model.number="exerciseForm.distance_meters" type="number" min="0" placeholder="100" class="input" />
            </div>
          </div>

          <div>
            <label class="label">Notes</label>
            <textarea v-model="exerciseForm.notes" rows="2" placeholder="Additional notes..." class="input resize-none"></textarea>
          </div>

          <!-- Advanced -->
          <details class="group">
            <summary class="text-xs font-semibold text-gray-500 cursor-pointer hover:text-gray-700">Advanced Prescription</summary>
            <div class="mt-3 space-y-3">
              <div>
                <label class="label">Intensity Prescription</label>
                <input v-model="exerciseForm.intensity_prescription" type="text" placeholder="70-80% 1RM" class="input" />
              </div>
              <div class="grid grid-cols-2 gap-4">
                <div>
                  <label class="label">Tempo</label>
                  <input v-model="exerciseForm.tempo" type="text" placeholder="3-1-2-0" class="input" />
                </div>
                <div>
                  <label class="label">Superset Group</label>
                  <input v-model="exerciseForm.superset_group" type="text" placeholder="A" class="input" />
                </div>
              </div>
              <div>
                <label class="label">Video URL</label>
                <input v-model="exerciseForm.video_url" type="url" placeholder="https://..." class="input" />
              </div>
            </div>
          </details>

          <!-- Save button, with any problem beside it -->
          <p v-if="errorMessage" role="alert" class="p-3 bg-red-50 rounded-xl text-red-700 text-sm">{{ errorMessage }}</p>
          <div class="flex gap-3 pt-2">
            <button
              @click="saveExercise"
              :disabled="saving || !exerciseForm.name.trim()"
              class="flex-1 btn-primary py-2.5"
            >
              {{ saving ? 'Saving...' : (editingExerciseId ? 'Save Changes' : 'Add Exercise') }}
            </button>
            <button @click="closeExerciseModal" class="btn-secondary py-2.5">Cancel</button>
          </div>
        </div>
      </div>

      <!-- Empty state when no exercise selected -->
      <div v-else class="bg-gray-50 rounded-xl border-2 border-dashed border-gray-200 p-8 text-center">
        <svg xmlns="http://www.w3.org/2000/svg" class="w-10 h-10 mx-auto text-gray-300 mb-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.5">
          <path stroke-linecap="round" stroke-linejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
        </svg>
        <p class="text-sm text-gray-400 font-medium">Click an exercise to edit</p>
        <p class="text-xs text-gray-400 mt-1">Or add a new exercise to get started</p>
      </div>
    </div>
    </div><!-- /content flex container -->

    <LessonEditor
      v-if="showLessonEditor"
      :lesson="editingLesson"
      :saving="saving"
      :error="errorMessage"
      @save="saveLesson"
      @cancel="showLessonEditor = false; errorMessage = ''"
    />

    <!-- Delete Confirm Dialog -->
    <ConfirmDialog
      :open="showDeleteConfirm"
      title="Delete this?"
      message="It will be removed from the session. This cannot be undone."
      confirm-text="Delete"
      :loading="deletingExercise"
      @confirm="handleDeleteExercise"
      @cancel="showDeleteConfirm = false"
    />

    <!-- Toast -->
    <Toast
      :message="toastMessage"
      :type="toastType"
      :visible="toastVisible"
      @close="toastVisible = false"
    />

    <!-- Exercise Library Modal -->
    <Teleport to="body">
      <div
        v-if="showExerciseLibrary"
        class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black bg-opacity-50"
        @click.self="showExerciseLibrary = false"
      >
        <div class="bg-white w-full sm:max-w-3xl sm:rounded-2xl rounded-t-2xl max-h-[90vh] flex flex-col animate-slide-up">
          <div class="p-4 border-b border-feed-border flex items-center justify-between flex-shrink-0">
            <h2 class="font-semibold text-lg">Exercise Library</h2>
            <button
              @click="showExerciseLibrary = false"
              class="w-8 h-8 rounded-full hover:bg-gray-100 flex items-center justify-center"
            >
              <svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
          <div class="flex-1 overflow-y-auto">
            <ExerciseLibrary
              :selectable="true"
              @select="handleLibrarySelect"
            />
          </div>
        </div>
      </div>
    </Teleport>

    <!-- Exercise Modal (mobile only — desktop uses inline right panel) -->
    <div
      v-if="showExerciseModal"
      class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black bg-opacity-50 p-4 md:hidden"
      @click.self="closeExerciseModal"
    >
      <div class="bg-white w-full sm:max-w-2xl sm:rounded-2xl rounded-t-2xl max-h-[90vh] flex flex-col animate-slide-up">
        <!-- Header -->
        <div class="p-4 border-b border-feed-border flex items-center justify-between flex-shrink-0">
          <h2 class="font-semibold text-lg">
            {{ editingExerciseId ? 'Edit Exercise' : 'Add Exercise' }}
          </h2>
          <button
            @click="closeExerciseModal"
            class="w-8 h-8 rounded-full hover:bg-gray-100 flex items-center justify-center"
          >
            <svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
              <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <!-- Content - scrollable -->
        <div class="flex-1 overflow-y-auto p-4 space-y-4">
          <!-- Exercise name -->
          <div>
            <label class="label">Exercise Name *</label>
            <input
              v-model="exerciseForm.name"
              type="text"
              placeholder="e.g., Back Squat"
              class="input"
              required
            />
          </div>

          <!-- Description -->
          <div>
            <label class="label">Description / Instructions</label>
            <textarea
              v-model="exerciseForm.description"
              rows="2"
              placeholder="Brief instructions or notes..."
              class="input resize-none"
            ></textarea>
          </div>

          <!-- Parameters grid -->
          <div class="grid grid-cols-2 gap-4">
            <!-- Sets -->
            <div>
              <label class="label">Sets</label>
              <input
                v-model="exerciseForm.sets"
                type="text"
                inputmode="numeric"
                placeholder="3 or 3-4"
                class="input"
              />
            </div>

            <!-- Reps -->
            <div>
              <label class="label">Reps</label>
              <input
                v-model="exerciseForm.reps"
                type="text"
                placeholder="8-10"
                class="input"
              />
              <p class="helper-text">Can be range: 8-10</p>
            </div>

            <!-- Weight -->
            <div>
              <label class="label">Weight (kg)</label>
              <input
                v-model.number="exerciseForm.weight_kg"
                type="number"
                step="0.5"
                min="0"
                placeholder="100"
                class="input"
              />
            </div>

            <!-- RPE -->
            <div>
              <label class="label">RPE</label>
              <input
                v-model.number="exerciseForm.rpe"
                type="number"
                min="1"
                max="10"
                step="0.5"
                placeholder="8"
                class="input"
              />
              <p class="helper-text">1-10 scale</p>
            </div>

            <!-- Duration -->
            <div>
              <label class="label">Duration (seconds)</label>
              <input
                v-model.number="exerciseForm.duration_seconds"
                type="number"
                min="0"
                placeholder="60"
                class="input"
              />
            </div>

            <!-- Distance -->
            <div>
              <label class="label">Distance (meters)</label>
              <input
                v-model.number="exerciseForm.distance_meters"
                type="number"
                min="0"
                placeholder="400"
                class="input"
              />
            </div>

            <!-- Intensity % -->
            <div>
              <label class="label">Intensity (%)</label>
              <input
                v-model.number="exerciseForm.intensity_percent"
                type="number"
                min="0"
                max="100"
                placeholder="85"
                class="input"
              />
            </div>

            <!-- Target time -->
            <div>
              <label class="label">Target Time (sec)</label>
              <input
                v-model.number="exerciseForm.target_time_seconds"
                type="number"
                min="0"
                placeholder="90"
                class="input"
              />
            </div>
          </div>

          <!-- Rest period -->
          <div>
            <label class="label">Rest Between Sets (seconds)</label>
            <input
              v-model.number="exerciseForm.rest_seconds"
              type="number"
              placeholder="90"
              class="input"
            />
          </div>

          <!-- Sprint 9.3b: Enrichment fields -->
          <div class="pt-3 border-t border-gray-100">
            <div class="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-3">Advanced Prescription</div>
            <div class="grid grid-cols-2 gap-4">
              <!-- Intensity Prescription -->
              <div class="col-span-2 sm:col-span-1">
                <label class="label">Intensity Prescription</label>
                <input
                  v-model="exerciseForm.intensity_prescription"
                  type="text"
                  placeholder="e.g., 80% 1RM, Zone 3, RPE 7-8"
                  class="input"
                />
                <p class="helper-text">%, RPE range, pace, HR zone, velocity</p>
              </div>

              <!-- Tempo -->
              <div class="col-span-2 sm:col-span-1">
                <label class="label">Tempo</label>
                <input
                  v-model="exerciseForm.tempo"
                  type="text"
                  placeholder="e.g., 3-1-2-0"
                  class="input"
                />
                <p class="helper-text">Eccentric-Pause-Concentric-Pause</p>
              </div>

              <!-- Superset Group -->
              <div class="col-span-2">
                <label class="label">Superset Group</label>
                <input
                  v-model="exerciseForm.superset_group"
                  type="text"
                  placeholder="A"
                  maxlength="3"
                  class="input"
                />
                <p class="helper-text">Give exercises done back to back the same letter</p>
              </div>
            </div>
          </div>

          <!-- Notes -->
          <div>
            <label class="label">Coach Notes</label>
            <textarea
              v-model="exerciseForm.notes"
              rows="2"
              placeholder="Additional notes for the athlete..."
              class="input resize-none"
            ></textarea>
          </div>

          <!-- Video URL -->
          <div>
            <label class="label">Demo Video Link</label>
            <input
              v-model="exerciseForm.video_url"
              type="url"
              placeholder="https://youtube.com/watch?v=..."
              class="input"
            />
            <p class="helper-text">Athletes can watch it from the exercise. YouTube, Vimeo and video files play in the app; other links open in a new tab.</p>
          </div>

          <!-- Info -->
          <div class="p-3 bg-blue-50 border border-blue-200 rounded-xl text-sm text-blue-800">
            <p class="font-medium mb-1">💡 Flexible Structure</p>
            <p>Only fill in the fields relevant to this exercise. Blank fields won't appear for athletes.</p>
          </div>
        </div>

        <!-- Footer -->
        <div class="p-4 border-t border-feed-border flex-shrink-0 space-y-2">
          <p v-if="errorMessage" role="alert" class="p-3 bg-red-50 rounded-xl text-red-700 text-sm">{{ errorMessage }}</p>
          <button
            @click="saveExercise"
            :disabled="!exerciseForm.name || saving"
            class="btn-primary w-full"
          >
            <span v-if="saving" class="flex items-center gap-2 justify-center">
              <svg class="animate-spin h-4 w-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
                <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
              </svg>
              Saving...
            </span>
            <span v-else>{{ editingExerciseId ? 'Save Changes' : 'Add Exercise' }}</span>
          </button>
          <button
            @click="closeExerciseModal"
            class="btn-secondary w-full"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>

    <!-- Athlete Preview Modal -->
    <Teleport to="body">
      <div
        v-if="showPreview"
        class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black bg-opacity-50"
        @click.self="showPreview = false"
      >
        <div class="bg-gray-50 w-full sm:max-w-lg sm:rounded-2xl rounded-t-2xl max-h-[90vh] flex flex-col animate-slide-up">
          <!-- Preview Header -->
          <div class="bg-white rounded-t-2xl border-b border-gray-200 p-4">
            <div class="flex items-center justify-between mb-2">
              <div class="flex items-center gap-2">
                <span class="bg-valencia-100 text-valencia-700 text-xs font-semibold px-2.5 py-0.5 rounded-full">
                  Athlete Preview
                </span>
              </div>
              <button
                @click="showPreview = false"
                class="w-8 h-8 rounded-full hover:bg-gray-100 flex items-center justify-center"
              >
                <svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            <h2 class="font-display text-xl font-bold text-gray-900">
              {{ isSessionMode ? (sessionName || 'Session') : (workout?.name || 'Workout') }}
            </h2>
            <!-- Fake progress bar -->
            <div class="mt-3 flex items-center gap-2 text-sm text-gray-500">
              <div class="flex-1 h-1.5 bg-gray-200 rounded-full overflow-hidden">
                <div class="h-full bg-valencia-500 rounded-full" style="width: 0%"></div>
              </div>
              <span>0 / {{ itemCount }}</span>
            </div>
          </div>

          <!-- Description if present -->
          <div v-if="workout?.description" class="bg-white mx-3 mt-3 p-3 rounded-xl border border-gray-200">
            <p class="text-sm text-gray-700 whitespace-pre-line">{{ workout.description }}</p>
          </div>

          <!-- Exercise list -->
          <div class="flex-1 overflow-y-auto p-3 space-y-2">
            <template v-for="(exercise, idx) in exercises" :key="(exercise as any).id || idx">
              <!-- Section header divider -->
              <div v-if="(exercise as any).is_section_header" class="pt-3 pb-1">
                <div class="flex items-center gap-3">
                  <div class="flex-1 h-px bg-gray-300"></div>
                  <span class="text-xs font-bold uppercase tracking-wider text-gray-500">{{ exercise.name }}</span>
                  <div class="flex-1 h-px bg-gray-300"></div>
                </div>
              </div>
              <LessonCard v-else-if="exercise.is_lesson" class="bg-white rounded-xl border border-summit-200 p-3" :lesson="exercise" />
              <!-- Exercise card -->
              <div v-else class="bg-white rounded-xl border border-gray-200 p-3">
                <div class="flex items-start gap-3">
                  <div class="w-7 h-7 rounded-full bg-valencia-100 text-valencia-700 flex items-center justify-center text-sm font-bold flex-shrink-0 mt-0.5">
                    {{ getExerciseNumber(idx) }}
                  </div>
                  <div class="flex-1 min-w-0">
                    <p class="font-semibold text-gray-900 text-sm" :title="(exercise as any).raw_name ? exercise.name : undefined">
                      {{ (exercise as any).raw_name || exercise.name }}
                      <span v-if="(exercise as any).raw_name" class="text-[10px] font-medium text-amber-500 ml-1">alias</span>
                    </p>
                    <!-- Prescription grid -->
                    <div class="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600">
                      <span v-if="exercise.sets" class="flex items-center gap-1">
                        <span class="font-medium text-gray-500">Sets</span> {{ exercise.sets }}
                      </span>
                      <span v-if="exercise.reps" class="flex items-center gap-1">
                        <span class="font-medium text-gray-500">Reps</span> {{ exercise.reps }}
                      </span>
                      <span v-if="exercise.weight_kg" class="flex items-center gap-1">
                        <span class="font-medium text-gray-500">Weight</span> {{ exercise.weight_kg }}kg
                      </span>
                      <span v-if="exercise.intensity_percent" class="flex items-center gap-1">
                        <span class="font-medium text-gray-500">Intensity</span> {{ exercise.intensity_percent }}%
                      </span>
                      <span v-if="exercise.duration_seconds" class="flex items-center gap-1">
                        <span class="font-medium text-gray-500">Time</span> {{ exercise.duration_seconds }}s
                      </span>
                      <span v-if="exercise.distance_meters" class="flex items-center gap-1">
                        <span class="font-medium text-gray-500">Dist</span> {{ exercise.distance_meters }}m
                      </span>
                      <span v-if="exercise.tempo" class="flex items-center gap-1">
                        <span class="font-medium text-gray-500">Tempo</span> {{ exercise.tempo }}
                      </span>
                      <span v-if="exercise.rpe" class="flex items-center gap-1">
                        <span class="font-medium text-gray-500">RPE</span> {{ exercise.rpe }}
                      </span>
                      <span v-if="exercise.rest_seconds" class="flex items-center gap-1">
                        <span class="font-medium text-gray-500">Rest</span> {{ exercise.rest_seconds }}s
                      </span>
                    </div>
                    <!-- Notes -->
                    <p v-if="exercise.notes" class="mt-1.5 text-xs text-gray-500 italic">{{ exercise.notes }}</p>
                  </div>
                </div>
              </div>
            </template>
            <!-- Empty state -->
            <div v-if="exercises.length === 0" class="text-center py-8 text-gray-400 text-sm">
              No exercises yet
            </div>
          </div>

          <!-- Footer -->
          <div class="p-3 bg-white border-t border-gray-200 rounded-b-2xl sm:rounded-b-2xl">
            <button
              @click="showPreview = false"
              class="w-full py-2.5 text-sm font-semibold text-gray-600 hover:bg-gray-100 rounded-xl transition-colors"
            >
              Close Preview
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>
