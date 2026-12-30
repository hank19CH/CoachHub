<script setup lang="ts">
/** A finished session: what the athlete logged and what the coach said about it. */
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { fetchResult, type SessionResult } from '@/services/results'
import { getOrCreateConversation } from '@/services/messages'
import { reportError } from '@/utils/errorReporting'
import { parseIsoDate } from '@/utils/dates'
import CompletionResults from '@/components/coach/CompletionResults.vue'
import PageHeader from '@/components/ui/PageHeader.vue'

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()

const result = ref<SessionResult | null>(null)
const loading = ref(true)
const error = ref('')
const opening = ref(false)

const coachName = computed(() => result.value?.assignment?.coach?.display_name || 'Your coach')
const day = computed(() => {
  const r = result.value
  if (!r) return ''
  const date = r.assignment ? parseIsoDate(r.assignment.assigned_date) : new Date(r.completed_at)
  return date.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
})
const facts = computed(() =>
  [
    result.value?.duration_minutes && `${result.value.duration_minutes} min`,
    result.value?.overall_rpe && `Effort ${result.value.overall_rpe} of 10`,
  ].filter(Boolean).join(' · '),
)

async function load() {
  loading.value = true
  error.value = ''
  try {
    result.value = await fetchResult(authStore.user!.id, route.params.id as string)
    if (!result.value) error.value = 'There are no saved results for this session.'
  } catch (e) {
    reportError(e, 'WorkoutResultView')
    error.value = 'Could not load this session. Check your connection and try again.'
  } finally {
    loading.value = false
  }
}
onMounted(load)

async function replyToCoach() {
  const coachId = result.value?.assignment?.coach?.id
  if (!coachId || opening.value) return
  opening.value = true
  try {
    const conversation = await getOrCreateConversation(authStore.user!.id, coachId)
    router.push(`/messages/${conversation.id}`)
  } catch (e) {
    reportError(e, 'WorkoutResultView')
    error.value = 'Could not open the conversation. Try again from Messages.'
  } finally {
    opening.value = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-gray-50 pb-20">
    <PageHeader title="Session results" show-back back-to="/athlete/dashboard" />
    <div class="max-w-2xl mx-auto px-4 py-6 space-y-6">
      <p v-if="loading" class="text-center text-gray-600 py-12">Loading...</p>
      <div v-if="error" class="card p-4 space-y-3">
        <p class="text-gray-800">{{ error }}</p>
        <button v-if="!result" class="btn-secondary btn-sm" @click="load">Try again</button>
      </div>

      <template v-if="result">
        <div>
          <h2 class="text-2xl font-bold text-gray-900 break-words">{{ result.assignment?.workout?.name ?? 'Workout' }}</h2>
          <p class="text-gray-600">{{ day }}</p>
          <p v-if="facts" class="text-sm text-gray-600 mt-1">{{ facts }}</p>
        </div>

        <section class="rounded-xl border p-4" :class="result.coach_feedback ? 'bg-summit-50 border-summit-200' : 'bg-white border-gray-200'">
          <h3 class="font-semibold text-gray-900">
            {{ result.coach_feedback ? `${coachName} said` : 'Coach feedback' }}
          </h3>
          <p v-if="result.coach_feedback" class="mt-1 text-gray-800 whitespace-pre-line break-words">{{ result.coach_feedback }}</p>
          <p v-else class="mt-1 text-sm text-gray-600">Nothing yet. You'll get a notification when {{ coachName }} replies.</p>
          <button v-if="result.assignment?.coach" class="btn-secondary btn-sm mt-3" :disabled="opening" @click="replyToCoach">
            Message {{ coachName }}
          </button>
        </section>

        <section v-if="result.session_feedback?.notes" class="card p-4">
          <h3 class="font-semibold text-gray-900">Your note</h3>
          <p class="mt-1 text-gray-800 whitespace-pre-line break-words">{{ result.session_feedback.notes }}</p>
        </section>

        <section>
          <h3 class="text-lg font-semibold text-gray-900 mb-3">What you did</h3>
          <CompletionResults v-if="result.exercise_results.length" class="bg-white" :results="result.exercise_results" :load-modifier="result.assignment?.load_modifier" />
          <p v-else class="text-sm text-gray-600">No exercises were logged.</p>
        </section>
      </template>
    </div>
  </div>
</template>
