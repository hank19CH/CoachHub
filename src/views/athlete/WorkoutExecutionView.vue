<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { completeWorkout } from '@/services/assignments'
import { assignmentsService } from '@/services/assignments'
import type { Assignment, Exercise, ExerciseResultData } from '@/services/assignments'
import { blankRows, leadingInt, logMode, summarize } from '@/utils/setResults'
import { clearDraft, loadDraft, saveDraft, type ExerciseDraft, type WorkoutDraft } from '@/utils/workoutDraft'
import LessonCard from '@/components/athlete/LessonCard.vue'
import ExerciseLogger from '@/components/athlete/ExerciseLogger.vue'
import RestTimer from '@/components/athlete/RestTimer.vue'
import WorkoutCompleteModal from '@/components/athlete/WorkoutCompleteModal.vue'
import WorkoutShareModal from '@/components/athlete/WorkoutShareModal.vue'
import type { ShareExercise } from '@/components/athlete/WorkoutShareModal.vue'
import FinishWorkoutModal from '@/components/athlete/FinishWorkoutModal.vue'
import Toast from '@/components/ui/Toast.vue'

// Router & auth
const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()

// State
const assignmentId = route.params.id as string
const assignment = ref<Assignment | null>(null)
const loading = ref(true)
const error = ref<string | null>(null)

const currentExerciseIndex = ref(0)
/** Everything logged so far. Stored on the phone at every edit (see utils/workoutDraft). */
const draft = ref<WorkoutDraft | null>(null)
/** Results the server flagged as personal bests, known once the session is saved */
const pbIds = ref<string[]>([])
const now = ref(Date.now())
const showRestTimer = ref(false)
const restDuration = ref(0)
const showCompleteModal = ref(false)
const showShareModal = ref(false)
const completionId = ref<string | null>(null)
const isSubmitting = ref(false)
const showFinish = ref(false)

// Toast state
const toastMessage = ref('')
const toastType = ref<'success' | 'error'>('success')
const toastVisible = ref(false)

function showToast(message: string, type: 'success' | 'error' = 'success') {
  toastMessage.value = message
  toastType.value = type
  toastVisible.value = true
}

// Computed
const allExercises = computed<Exercise[]>(() => {
  return assignment.value?.exercises || []
})

// Everything the athlete works through: exercises to log and lessons to tick off, not section headers
const exercises = computed<Exercise[]>(() => {
  return allExercises.value.filter(ex => !ex.is_section_header)
})

// Section header text that appears before the current exercise (for display)
const currentSectionHeader = computed<string | null>(() => {
  if (!assignment.value?.exercises) return null
  const all = assignment.value.exercises
  const current = exercises.value[currentExerciseIndex.value]
  if (!current) return null
  // A header belongs to the exercise straight after it
  const before = all[all.findIndex(e => e.id === current.id) - 1]
  return before?.is_section_header ? before.name : null
})

const currentExercise = computed<Exercise | null>(() => {
  if (exercises.value.length === 0) return null
  return exercises.value[currentExerciseIndex.value] || null
})

const entries = computed<(ExerciseDraft | null)[]>(() =>
  exercises.value.map(ex => draft.value?.exercises[ex.id] ?? null)
)
const currentEntry = computed(() => entries.value[currentExerciseIndex.value] ?? null)
const totalLogged = computed(() => entries.value.filter(e => e?.status === 'logged').length)
const lessonsDone = computed(() => exercises.value.filter((ex, i) => ex.is_lesson && entries.value[i]?.status === 'logged').length)
const hasExercises = computed(() => exercises.value.some(ex => !ex.is_lesson))
const totalOpen = computed(() => entries.value.filter(e => e?.status === 'open').length)

const progress = computed(() => {
  if (exercises.value.length === 0) return 0
  return Math.round(((exercises.value.length - totalOpen.value) / exercises.value.length) * 100)
})

const isLastExercise = computed(() => currentExerciseIndex.value === exercises.value.length - 1)

/** Null when a session was picked up again much later, where the elapsed time means nothing */
const elapsedMinutes = computed<number | null>(() => {
  if (!draft.value) return null
  const minutes = Math.max(0, Math.round((now.value - Date.parse(draft.value.startedAt)) / 60000))
  return minutes <= 360 ? minutes : null
})

const clock = setInterval(() => { now.value = Date.now() }, 15000)
onUnmounted(() => clearInterval(clock))

/** A fresh entry, prefilled with what the coach prescribed */
function blankEntry(ex: Exercise): ExerciseDraft {
  return {
    rows: blankRows(ex),
    setsCompleted: leadingInt(ex.sets, 1),
    durationSeconds: ex.duration_seconds,
    distanceMeters: ex.distance_meters,
    rpe: null,
    notes: '',
    status: 'open',
  }
}

onMounted(async () => {
  const athleteId = authStore.user?.id
  if (!athleteId) {
    router.push('/login')
    return
  }

  try {
    const found = await assignmentsService.fetchAssignmentById(athleteId, assignmentId)
    if (!found) {
      error.value = 'This workout is no longer on your schedule.'
      return
    }
    if (found.status === 'completed') {
      clearDraft(athleteId, assignmentId)
      router.replace(`/athlete/results/${assignmentId}`)
      return
    }
    assignment.value = found

    const saved = loadDraft(athleteId, assignmentId)
    draft.value = {
      startedAt: saved?.startedAt ?? new Date().toISOString(),
      index: 0,
      effort: saved?.effort ?? null,
      note: saved?.note ?? '',
      exercises: Object.fromEntries(exercises.value.map(ex => [ex.id, saved?.exercises[ex.id] ?? blankEntry(ex)])),
    }
    goTo(Math.min(saved?.index ?? 0, Math.max(0, exercises.value.length - 1)))
  } catch (err: any) {
    error.value = err.message || 'Failed to load workout'
  } finally {
    loading.value = false
  }
})

let storageWarned = false
function persist() {
  if (!authStore.user?.id || !draft.value) return
  if (!saveDraft(authStore.user.id, assignmentId, draft.value) && !storageWarned) {
    storageWarned = true
    showToast("This phone isn't keeping your progress. Finish before closing the page.", 'error')
  }
}

function goTo(index: number) {
  currentExerciseIndex.value = index
  if (draft.value) draft.value.index = index
  persist()
}

function handleChange(entry: ExerciseDraft) {
  const id = currentExercise.value?.id
  if (!id || !draft.value) return
  // Keep the status: editing a logged exercise updates it, typing in an open one doesn't log it
  draft.value.exercises[id] = { ...entry, status: draft.value.exercises[id]?.status ?? 'open' }
  persist()
}

/** Mark the current exercise and move on, resting first when the coach set a rest */
function settle(status: 'logged' | 'skipped') {
  if (!currentEntry.value) return
  currentEntry.value.status = status
  persist()
  if (isLastExercise.value) {
    requestFinish()
  } else if (status === 'logged' && currentExercise.value?.rest_seconds) {
    restDuration.value = currentExercise.value.rest_seconds
    showRestTimer.value = true
  } else {
    goTo(currentExerciseIndex.value + 1)
  }
}

function endRest() {
  showRestTimer.value = false
  goTo(currentExerciseIndex.value + 1)
}

function requestFinish() {
  if (totalLogged.value === 0) {
    showToast('Log or tick off at least one item before finishing.', 'error')
  } else {
    showFinish.value = true
  }
}

// The finish step writes into the draft, so its answers survive a failed save like everything else
const effort = computed({
  get: () => draft.value?.effort ?? null,
  set: v => { if (draft.value) { draft.value.effort = v; persist() } },
})
const note = computed({
  get: () => draft.value?.note ?? '',
  set: v => { if (draft.value) { draft.value.note = v; persist() } },
})

/** A ticked lesson is a result with no numbers in it */
const NOTHING_LOGGED: Omit<ExerciseResultData, 'exercise_id'> = {
  sets_completed: null, reps_completed: null, weight_used_kg: null, duration_seconds: null,
  distance_meters: null, rpe: null, is_pb: false, notes: null, set_results: [],
}

function toResult(ex: Exercise, e: ExerciseDraft): ExerciseResultData {
  if (ex.is_lesson) return { ...NOTHING_LOGGED, exercise_id: ex.id }
  const mode = logMode(ex)
  const best = summarize(e.rows)
  const reps = [...new Set(e.rows.map(r => r.reps).filter(Boolean))].join(', ')
  return {
    exercise_id: ex.id,
    sets_completed: mode === 'simple' ? e.setsCompleted : new Set(e.rows.map(r => r.set)).size,
    reps_completed: (mode === 'sets' ? reps : ex.reps) || null,
    weight_used_kg: best.weight_kg,
    duration_seconds: mode === 'timed_reps' ? best.seconds : e.durationSeconds,
    distance_meters: e.distanceMeters,
    rpe: e.rpe,
    is_pb: false, // decided when saving, against the stored bests
    notes: e.notes.trim() || null,
    set_results: e.rows,
  }
}

const loggedResults = computed(() =>
  exercises.value.flatMap((ex, i) => {
    const entry = entries.value[i]
    return entry?.status === 'logged' ? [toResult(ex, entry)] : []
  })
)

async function finishWorkout() {
  if (!authStore.user?.id || isSubmitting.value) return
  isSubmitting.value = true
  now.value = Date.now()

  const result = await completeWorkout(assignmentId, authStore.user.id, {
    durationMinutes: elapsedMinutes.value,
    athleteNotes: note.value.trim() || null,
    overallRpe: effort.value,
    exerciseResults: loggedResults.value,
    exercises: exercises.value,
  })
  isSubmitting.value = false
  showFinish.value = false

  if (!result.success) {
    // Stay here with everything still logged, so the athlete can try again
    console.error('Error saving workout:', result.error)
    showToast('Not saved yet. Your results are safe on this phone. Check your signal and try again.', 'error')
    return
  }
  toastVisible.value = false
  clearDraft(authStore.user.id, assignmentId)
  clearInterval(clock)
  completionId.value = result.completionId || null
  pbIds.value = result.pbExerciseIds ?? []
  showCompleteModal.value = true
}

// Share-related computed
const shareExercises = computed<ShareExercise[]>(() =>
  loggedResults.value.flatMap(result => {
    const ex = exercises.value.find(e => e.id === result.exercise_id)!
    if (ex.is_lesson) return [] // the coach's content stays between coach and athlete
    return [{
      id: ex.id,
      name: ex.name,
      sets: ex.sets,
      reps: ex.reps,
      weight_kg: ex.weight_kg,
      duration_seconds: ex.duration_seconds,
      distance_meters: ex.distance_meters,
      sets_completed: result.sets_completed,
      reps_completed: result.reps_completed,
      weight_used_kg: result.weight_used_kg,
      actual_duration_seconds: result.duration_seconds,
      actual_distance_meters: result.distance_meters,
      isPb: pbIds.value.includes(ex.id),
    }]
  })
)

// Handle share button from complete modal
function handleShare() {
  showCompleteModal.value = false
  showShareModal.value = true
}

// Handle post shared
function handleShared(_postId: string) {
  showShareModal.value = false
  showToast('Workout shared!')
  setTimeout(() => router.push('/athlete/dashboard'), 1200)
}

// Leaving keeps the draft on this phone, so there is nothing to confirm
function exitWorkout() {
  router.push('/athlete/dashboard')
}

// Handle modal close
function handleModalClose() {
  showCompleteModal.value = false
  router.push('/athlete/dashboard')
}
</script>

<template>
  <div class="min-h-screen bg-gray-50">
    <!-- Sticky header -->
    <div class="bg-white border-b sticky top-14 z-10">
      <div class="max-w-4xl mx-auto px-4 py-4">
        <div class="flex items-center justify-between">
          <!-- Exit button -->
          <button
            @click="exitWorkout"
            class="p-2 -ml-2 text-gray-600 hover:text-gray-900 rounded-lg hover:bg-gray-100"
          >
            <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>

          <!-- Workout title -->
          <div class="text-center flex-1 min-w-0 px-4">
            <h1 class="font-semibold text-lg truncate">{{ assignment?.workout?.name || 'Workout' }}</h1>
            <p v-if="exercises.length" class="text-sm text-gray-500">
              {{ currentExercise?.is_lesson ? 'Lesson' : 'Exercise' }}, {{ currentExerciseIndex + 1 }} of {{ exercises.length }}
            </p>
          </div>

          <!-- Timer display -->
          <div class="text-right text-sm text-gray-500">
            <template v-if="elapsedMinutes !== null">{{ elapsedMinutes }}m</template>
          </div>
        </div>

        <!-- Progress bar -->
        <div class="mt-3 bg-gray-200 rounded-full h-2 overflow-hidden">
          <div
            class="bg-valencia-500 h-full transition-all duration-500 ease-out"
            :style="{ width: `${progress}%` }"
          />
        </div>

        <!-- Exercise dots navigation -->
        <div v-if="exercises.length > 1" class="mt-3 flex flex-wrap justify-center gap-2">
          <button
            v-for="(ex, i) in exercises"
            :key="ex.id"
            :aria-label="`${ex.is_lesson ? 'Lesson' : 'Exercise'} ${i + 1}: ${ex.name}`"
            @click="goTo(i)"
            class="w-8 h-8 rounded-full flex items-center justify-center text-xs font-medium transition-colors flex-shrink-0"
            :class="[
              i === currentExerciseIndex
                ? 'bg-valencia-500 text-white'
                : entries[i]?.status === 'logged'
                  ? 'bg-green-100 text-green-800'
                  : entries[i]?.status === 'skipped'
                  ? 'bg-gray-100 text-gray-400 line-through'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
            ]"
          >
            {{ i + 1 }}
          </button>
        </div>
      </div>
    </div>

    <!-- Loading -->
    <div v-if="loading" class="flex items-center justify-center py-20">
      <div class="animate-spin rounded-full h-12 w-12 border-b-2 border-summit-600"></div>
    </div>

    <!-- Error -->
    <div v-else-if="error" class="max-w-4xl mx-auto px-4 py-8">
      <div class="bg-gray-100 text-gray-800 rounded-lg p-4 mb-4">
        <p class="font-medium">{{ error }}</p>
      </div>
      <button
        @click="router.push('/athlete/dashboard')"
        class="text-summit-600 hover:underline font-medium"
      >
        Back to Dashboard
      </button>
    </div>

    <!-- Workout content -->
    <div v-else class="max-w-4xl mx-auto px-4 py-6 pb-32">
      <!-- Section header divider (shows above exercise when entering a new section) -->
      <div v-if="currentSectionHeader" class="mb-4">
        <div class="flex items-center gap-3">
          <div class="flex-1 h-px bg-gray-300"></div>
          <span class="text-xs font-bold uppercase tracking-wider text-gray-500">{{ currentSectionHeader }}</span>
          <div class="flex-1 h-px bg-gray-300"></div>
        </div>
      </div>

      <!-- Current exercise logger -->
      <LessonCard
        v-if="currentExercise?.is_lesson"
        :key="`lesson-${currentExercise.id}`"
        class="bg-white rounded-xl shadow-sm p-4 sm:p-6"
        :lesson="currentExercise"
        :done="currentEntry?.status === 'logged'"
      />
      <ExerciseLogger
        v-else-if="currentExercise && currentEntry"
        :key="currentExercise.id"
        :exercise="currentExercise"
        :draft="currentEntry"
        @change="handleChange"
      />
      <p v-else class="text-center text-gray-600 py-12">Your coach hasn't added exercises to this workout yet.</p>

      <!-- Navigation buttons -->
      <div v-if="currentEntry" class="mt-6 space-y-3">
        <button class="btn-primary w-full py-3" :disabled="isSubmitting" @click="settle('logged')">
          {{ isSubmitting ? 'Saving...' : `${currentExercise?.is_lesson ? 'Mark as done' : 'Log'} and ${isLastExercise ? 'finish' : 'next'}` }}
        </button>
        <div class="flex gap-3">
          <button
            class="btn-secondary flex-1"
            :disabled="currentExerciseIndex === 0 || isSubmitting"
            @click="goTo(currentExerciseIndex - 1)"
          >
            Previous
          </button>
          <button class="btn-secondary flex-1" :disabled="isSubmitting" @click="settle('skipped')">
            {{ isLastExercise ? 'Skip and finish' : 'Skip' }}
          </button>
        </div>
        <button
          v-if="!isLastExercise && totalLogged > 0"
          class="w-full py-2 text-sm font-semibold text-summit-600"
          :disabled="isSubmitting"
          @click="requestFinish"
        >
          Finish workout now
        </button>
        <p class="text-center text-sm text-gray-600">
          {{ totalLogged }} of {{ exercises.length }} done. Progress is kept on this phone until you finish.
        </p>
      </div>
    </div>

    <!-- Rest timer modal -->
    <RestTimer
      v-if="showRestTimer"
      :duration="restDuration"
      @complete="endRest"
      @skip="endRest"
    />

    <!-- Completion modal -->
    <WorkoutCompleteModal
      v-if="showCompleteModal"
      :workout-name="assignment?.workout?.name || 'Workout'"
      :duration-minutes="elapsedMinutes"
      :exercises-completed="totalLogged - lessonsDone"
      :lessons-completed="lessonsDone"
      :has-pbs="pbIds.length > 0"
      @close="handleModalClose"
      @share="handleShare"
    />

    <!-- Share modal -->
    <WorkoutShareModal
      v-if="showShareModal && completionId"
      :completion-id="completionId"
      :workout-name="assignment?.workout?.name || 'Workout'"
      :duration="elapsedMinutes ?? 0"
      :exercises-completed="totalLogged - lessonsDone"
      :pb-count="pbIds.length"
      :exercises="shareExercises"
      @close="showShareModal = false"
      @shared="handleShared"
    />

    <!-- Finishing: effort, note, and a warning when exercises are left -->
    <FinishWorkoutModal
      v-if="showFinish"
      v-model:effort="effort"
      v-model:note="note"
      :open-count="totalOpen"
      :ask-effort="hasExercises"
      :saving="isSubmitting"
      @finish="finishWorkout"
      @cancel="showFinish = false"
    />

    <!-- Toast -->
    <Toast
      :message="toastMessage"
      :type="toastType"
      :visible="toastVisible"
      @close="toastVisible = false"
    />
  </div>
</template>
