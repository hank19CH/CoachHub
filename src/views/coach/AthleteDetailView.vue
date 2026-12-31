<script setup lang="ts">
import { isoDate } from '@/utils/dates'
import { ref, onMounted, computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { getAthleteWorkoutHistory, calculateCompliance } from '@/services/coaching'
import { fetchAthleteOverview, type AthleteOverview } from '@/services/athletes'
import { reportError } from '@/utils/errorReporting'
import WorkoutCompletionCard from '@/components/coach/WorkoutCompletionCard.vue'
import TrainingTrends from '@/components/progress/TrainingTrends.vue'
import PersonalBests from '@/components/progress/PersonalBests.vue'
import SendWelcome from '@/components/coach/SendWelcome.vue'
import SharedDocuments from '@/components/documents/SharedDocuments.vue'
import CoachNotes from '@/components/notes/CoachNotes.vue'
import SharedAnswers from '@/components/questionnaires/SharedAnswers.vue'
import SharedWithCoach from '@/components/coach/SharedWithCoach.vue'
import CheckInHistory from '@/components/progress/CheckInHistory.vue'
import PageHeader from '@/components/ui/PageHeader.vue'

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()

const athleteId = computed(() => route.params.id as string)
const workoutHistory = ref<any[]>([])
const compliance = ref<any>(null)
const overview = ref<AthleteOverview | null>(null)
const loading = ref(true)
const error = ref<string | null>(null)

onMounted(async () => {
  await Promise.all([
    fetchWorkoutHistory(),
    fetchOverview(),
    fetchCompliance()
  ])
})

async function fetchOverview() {
  try {
    overview.value = await fetchAthleteOverview(athleteId.value)
  } catch (err) {
    reportError(err, 'AthleteDetailView')
  }
}

async function fetchWorkoutHistory() {
  try {
    const data = await getAthleteWorkoutHistory(
      athleteId.value,
      authStore.user!.id
    )
    workoutHistory.value = data
  } catch (err: any) {
    console.error('Error fetching workout history:', err)
    error.value = err.message
  } finally {
    loading.value = false
  }
}

async function fetchCompliance() {
  try {
    const endDate = new Date()
    const startDate = new Date()
    startDate.setDate(startDate.getDate() - 30)

    const data = await calculateCompliance(
      athleteId.value,
      authStore.user!.id,
      {
        start: isoDate(startDate),
        end: isoDate(endDate)
      }
    )
    compliance.value = data
  } catch (err) {
    console.error('Error calculating compliance:', err)
  }
}

const athlete = computed(() => overview.value?.profile ?? null)
const about = computed(() => [overview.value?.sport, ...(overview.value?.events ?? [])].filter(Boolean).join(' · '))
</script>

<template>
  <div>
    <PageHeader
      :title="athlete?.display_name || 'Athlete'"
      show-back
      back-to="/coach/athletes"
    />

    <div class="max-w-2xl mx-auto px-4 py-6 pb-20">
    <!-- Loading -->
    <div v-if="loading" class="text-center py-12">
      <div class="animate-spin h-8 w-8 border-4 border-summit-800 border-t-transparent rounded-full mx-auto"></div>
      <p class="mt-3 text-gray-600 text-sm">Loading athlete data...</p>
    </div>

    <!-- Error -->
    <div v-else-if="error" class="p-4 bg-red-50 border border-red-200 rounded-xl">
      <p class="text-red-800 text-sm">{{ error }}</p>
    </div>

    <!-- Content -->
    <div v-else>
      <!-- Athlete Header -->
      <div class="flex items-center gap-4 pb-6 border-b border-gray-200">
        <img
          :src="athlete?.avatar_url || '/default-avatar.svg'"
          :alt="athlete?.display_name"
          class="avatar-xl ring-2 ring-white shadow-sm"
        />
        <div class="flex-1">
          <h1 class="text-2xl font-bold text-gray-900">
            {{ athlete?.display_name || 'Athlete' }}
          </h1>
          <p v-if="athlete?.username" class="text-gray-600">@{{ athlete.username }}</p>
          <p class="text-sm text-gray-500 mt-1">
            {{ workoutHistory.length }} {{ workoutHistory.length === 1 ? 'workout' : 'workouts' }} completed
          </p>
        </div>
      </div>

      <!-- What the athlete told us at sign-up, once they share it -->
      <dl v-if="about || overview?.goals.length" class="mt-6 card p-4 space-y-2 text-sm">
        <div v-if="about"><dt class="font-semibold text-gray-900">Sport</dt><dd class="text-gray-700">{{ about }}</dd></div>
        <div v-if="overview?.goals.length"><dt class="font-semibold text-gray-900">Goals</dt><dd class="text-gray-700">{{ overview.goals.join(', ') }}</dd></div>
      </dl>

      <SendWelcome :athlete-id="athleteId" :name="athlete?.display_name || 'The athlete'" class="mt-6" />

      <!-- Compliance Metrics -->
      <div v-if="compliance" class="mt-8">
        <h2 class="text-lg font-semibold text-gray-900 mb-3">30-Day Compliance</h2>
        <div class="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div class="card p-4 text-center">
            <p class="text-2xl font-bold text-summit-800">{{ compliance.complianceRate }}%</p>
            <p class="text-xs text-gray-600 mt-1">Completion Rate</p>
          </div>
          <div class="card p-4 text-center">
            <p class="text-2xl font-bold text-summit-800">{{ compliance.totalCompleted }}/{{ compliance.totalAssigned }}</p>
            <p class="text-xs text-gray-600 mt-1">Completed</p>
          </div>
          <div class="card p-4 text-center">
            <p class="text-2xl font-bold text-summit-800">{{ compliance.currentStreak }}</p>
            <p class="text-xs text-gray-600 mt-1">Current Streak</p>
          </div>
          <div class="card p-4 text-center">
            <p class="text-2xl font-bold" :class="compliance.missedWorkouts > 0 ? 'text-red-600' : 'text-green-600'">
              {{ compliance.missedWorkouts }}
            </p>
            <p class="text-xs text-gray-600 mt-1">Missed</p>
          </div>
        </div>
      </div>

      <TrainingTrends :athlete-id="athleteId" class="mt-8" />
      <!-- Bests from this coach's sessions; all of them, and check-ins, once shared -->
      <PersonalBests :athlete-id="athleteId" class="mt-8" />
      <CheckInHistory :athlete-id="athleteId" class="mt-8" />
      <CoachNotes :athlete-id="athleteId" :name="athlete?.display_name || 'The athlete'" class="mt-8" />
      <SharedAnswers :athlete-id="athleteId" class="mt-8" />
      <SharedDocuments :athlete-id="athleteId" :name="athlete?.display_name || 'The athlete'" class="mt-8" />
      <SharedWithCoach :athlete-id="athleteId" :name="athlete?.display_name || 'The athlete'" class="mt-8" />

      <!-- Workout History -->
      <div class="mt-8">
        <h2 class="text-lg font-semibold text-gray-900 mb-4">Workout History</h2>
        <div v-if="workoutHistory.length" class="space-y-4">
          <WorkoutCompletionCard
            v-for="completion in workoutHistory"
            :key="completion.id"
            :completion="completion"
            @feedback-added="fetchWorkoutHistory"
          />
        </div>
        <div v-else class="text-center py-8">
          <p class="text-sm text-gray-500">No workout history yet</p>
        </div>
      </div>
    </div>
    </div>
  </div>
</template>
