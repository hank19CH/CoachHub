<script setup lang="ts">
/**
 * Logs one exercise. The parent owns the draft: every edit is emitted so it can be stored at once,
 * and the parent decides when the exercise counts as logged. Mount with :key="exercise.id".
 */
import { computed, reactive, ref } from 'vue'
import ExerciseVideo from './ExerciseVideo.vue'
import { supersetLetter } from '../../../supabase/functions/_shared/planDelivery'
import type { Exercise } from '@/services/assignments'
import type { ExerciseDraft } from '@/utils/workoutDraft'
import { describePrescription, formatSeconds, logMode, parseSeconds, type SetResult } from '@/utils/setResults'

const props = defineProps<{
  exercise: Exercise
  draft: ExerciseDraft
}>()

const emit = defineEmits<{
  change: [draft: ExerciseDraft]
}>()

const superset = supersetLetter(props.exercise.superset_group)
const mode = logMode(props.exercise)
const local = reactive<ExerciseDraft>(JSON.parse(JSON.stringify(props.draft)))

const showWeight = mode === 'sets' || !!props.exercise.weight_kg
const showReps = mode === 'sets' && !!props.exercise.reps
/** One continuous effort (a long run, a row): the distance covered can differ from the plan */
const showDistance = computed(() => mode === 'timed_reps' && local.rows.length === 1)
const multipleReps = computed(() => local.rows.some(r => (r.rep ?? 1) > 1))

// Times are typed as text ("4.52", "1:02.5") and stored as seconds
const asText = (s: number | null | undefined) => formatSeconds(s).replace('s', '')
const timeText = ref(local.rows.map(r => asText(r.seconds)))
const durationText = ref(asText(local.durationSeconds))
const badTime = (text: string) => text.trim() !== '' && parseSeconds(text) === null
const anyBadTime = computed(() => timeText.value.some(badTime) || badTime(durationText.value))

function changed() {
  emit('change', JSON.parse(JSON.stringify(local)))
}

function setTime(i: number, text: string) {
  timeText.value[i] = text
  local.rows[i]!.seconds = parseSeconds(text)
  changed()
}

function setDuration(text: string) {
  durationText.value = text
  local.durationSeconds = parseSeconds(text)
  changed()
}

/** Number inputs give text; blank or invalid means "not recorded" */
function toNumber(text: string): number | null {
  const n = Number(text.replace(',', '.'))
  return text.trim() !== '' && Number.isFinite(n) && n >= 0 ? n : null
}

function label(row: SetResult): string {
  if (mode === 'sets') return `Set ${row.set}`
  if (!multipleReps.value) return local.rows.length > 1 ? `Rep ${row.set}` : 'Time'
  return local.rows.some(r => r.set > 1) ? `Set ${row.set}, rep ${row.rep}` : `Rep ${row.rep}`
}

function addRow() {
  const last = local.rows[local.rows.length - 1]
  if (!last) return
  local.rows.push(
    mode === 'sets' || !multipleReps.value
      ? { ...last, set: last.set + 1 }
      : { ...last, rep: (last.rep ?? 0) + 1, seconds: null },
  )
  local.rows[local.rows.length - 1]!.seconds = null
  timeText.value.push('')
  changed()
}

function removeRow(i: number) {
  local.rows.splice(i, 1)
  timeText.value.splice(i, 1)
  changed()
}

const inputClass =
  'w-full min-w-0 px-3 py-3 border border-gray-300 rounded-lg text-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-valencia-500'
</script>

<template>
  <div class="bg-white rounded-xl shadow-sm p-4 sm:p-6">
    <!-- What the coach asked for -->
    <div class="mb-5">
      <div class="flex items-start justify-between gap-3">
        <h2 class="text-2xl font-bold text-gray-900 min-w-0 break-words">{{ exercise.name }}</h2>
        <span
          v-if="draft.status !== 'open'"
          class="flex-shrink-0 px-3 py-1 rounded-full text-sm font-medium"
          :class="draft.status === 'logged' ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-700'"
        >
          {{ draft.status === 'logged' ? 'Logged' : 'Skipped' }}
        </span>
      </div>
      <p class="mt-1 text-gray-700">
        {{ describePrescription(exercise) }}
        <span v-if="exercise.rest_seconds"> · {{ formatSeconds(exercise.rest_seconds) }} rest</span>
      </p>
      <p v-if="superset" class="mt-1 text-sm font-medium text-summit-700">Superset {{ superset }}: alternate with the other {{ superset }} exercises.</p>
      <p v-if="exercise.description" class="mt-3 text-sm text-gray-700 whitespace-pre-line break-words">{{ exercise.description }}</p>
      <ExerciseVideo class="mt-3" :url="exercise.video_url" :exercise-name="exercise.name" />
      <p v-if="exercise.notes" class="mt-3 p-3 bg-blue-50 rounded-lg text-sm text-blue-900 break-words">
        <strong>Coach's note:</strong> {{ exercise.notes }}
      </p>
    </div>

    <div class="space-y-5">
      <!-- One row per rep or set -->
      <div v-if="local.rows.length" class="space-y-2">
        <p class="text-sm text-gray-600">
          {{ mode === 'timed_reps' ? 'Times are optional. Type seconds, like 4.52, or 1:02.5.' : 'Weight is optional.' }}
        </p>
        <div v-for="(row, i) in local.rows" :key="i" class="flex items-center gap-2">
          <span class="w-24 flex-shrink-0 text-sm font-medium text-gray-700">{{ label(row) }}</span>
          <input
            v-if="mode === 'timed_reps'"
            :value="timeText[i]"
            :aria-label="`${label(row)} time`"
            :aria-invalid="badTime(timeText[i] ?? '')"
            :class="[inputClass, badTime(timeText[i] ?? '') && 'border-red-500']"
            type="text"
            inputmode="decimal"
            autocomplete="off"
            placeholder="sec"
            @input="setTime(i, ($event.target as HTMLInputElement).value)"
          />
          <input
            v-if="showReps"
            :value="row.reps"
            :aria-label="`${label(row)} reps`"
            :class="inputClass"
            type="text"
            autocomplete="off"
            placeholder="reps"
            @input="row.reps = ($event.target as HTMLInputElement).value || null; changed()"
          />
          <input
            v-if="showWeight"
            :value="row.weight_kg"
            :aria-label="`${label(row)} weight in kilograms`"
            :class="inputClass"
            type="text"
            inputmode="decimal"
            autocomplete="off"
            placeholder="kg"
            @input="row.weight_kg = toNumber(($event.target as HTMLInputElement).value); changed()"
          />
          <button
            v-if="local.rows.length > 1"
            class="flex-shrink-0 w-9 h-11 text-xl text-gray-500 hover:text-gray-900"
            :aria-label="`Remove ${label(row)}`"
            @click="removeRow(i)"
          >
            &times;
          </button>
        </div>
        <button class="py-2 text-sm font-semibold text-summit-600" @click="addRow">
          {{ mode === 'sets' ? 'Add a set' : 'Add a rep' }}
        </button>
      </div>

      <!-- Holds and steady work: sets done and how long -->
      <div v-if="mode === 'simple'" class="flex gap-3">
        <label class="flex-1 min-w-0 text-sm font-medium text-gray-700">
          Sets done
          <input
            :value="local.setsCompleted"
            :class="[inputClass, 'mt-1']"
            type="text"
            inputmode="numeric"
            @input="local.setsCompleted = toNumber(($event.target as HTMLInputElement).value); changed()"
          />
        </label>
        <label v-if="exercise.duration_seconds" class="flex-1 min-w-0 text-sm font-medium text-gray-700">
          Time (sec or m:ss)
          <input
            :value="durationText"
            :class="[inputClass, 'mt-1', badTime(durationText) && 'border-red-500']"
            type="text"
            autocomplete="off"
            @input="setDuration(($event.target as HTMLInputElement).value)"
          />
        </label>
      </div>
      <p v-if="anyBadTime" role="alert" class="text-sm text-red-700">
        That time can't be read, so it won't be saved. Use 4.52 or 1:02.5.
      </p>

      <label v-if="showDistance" class="block text-sm font-medium text-gray-700">
        Distance covered (m)
        <input
          :value="local.distanceMeters"
          :class="[inputClass, 'mt-1']"
          type="text"
          inputmode="decimal"
          @input="local.distanceMeters = toNumber(($event.target as HTMLInputElement).value); changed()"
        />
      </label>

      <!-- RPE -->
      <div>
        <p class="text-sm font-medium text-gray-700 mb-2">How hard was it? (RPE, optional)</p>
        <div class="grid grid-cols-5 sm:grid-cols-10 gap-2">
          <button
            v-for="n in 10"
            :key="n"
            :aria-pressed="local.rpe === n"
            class="py-3 rounded-lg font-medium text-sm transition-colors"
            :class="local.rpe === n ? 'bg-valencia-500 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'"
            @click="local.rpe = local.rpe === n ? null : n; changed()"
          >
            {{ n }}
          </button>
        </div>
      </div>

      <!-- Notes -->
      <label class="block text-sm font-medium text-gray-700">
        Notes (optional)
        <textarea
          v-model="local.notes"
          rows="2"
          placeholder="How did this feel?"
          class="mt-1 w-full px-3 py-3 border border-gray-300 rounded-lg text-base font-normal focus:outline-none focus:ring-2 focus:ring-valencia-500"
          @input="changed"
        />
      </label>
    </div>
  </div>
</template>
