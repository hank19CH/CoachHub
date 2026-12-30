<script setup lang="ts">
import { isoDate } from '@/utils/dates'
import { ref, onMounted, computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { getAthleteWorkoutHistory, calculateCompliance } from '@/services/coaching'
import { fetchAthleteOverview, type AthleteOverview } from '@/services/athletes'
import { readinessService } from '@/services/readiness'
import { formatPbValue } from '@/utils/setResults'
import { describeReadiness } from '@/utils/readiness'
import { parseIsoDate } from '@/utils/dates'
import { reportError } from '@/utils/errorReporting'
import WorkoutCompletionCard from '@/components/coach/WorkoutCompletionCard.vue'
import PerformanceTrendsChart from '@/components/coach/PerformanceTrendsChart.vue'
import PageHeader from '@/components/ui/PageHeader.vue'

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()

const athleteId = computed(() => route.params.id as string)
const workoutHistory = ref<any[]>([])
const compliance = ref<any>(null)
const overview = ref<AthleteOverview | null>(null)
const checkIns = ref<Awaited<ReturnType<typeof readinessService.getReadinessHistory>>>([])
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
    ;[overview.value, checkIns.value] = await Promise.all([
      fetchAthleteOverview(athleteId.value),
      readinessService.getReadinessHistory(athleteId.value, 7),
    ])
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
const shortDate = (d: string) => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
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

      <!-- What the athlete told us at sign-up -->
      <dl v-if="about || overview?.goals.length" class="mt-6 card p-4 space-y-2 text-sm">
        <div v-if="about"><dt class="font-semibold text-gray-900">Sport</dt><dd class="text-gray-700">{{ about }}</dd></div>
        <div v-if="overview?.goals.length"><dt class="font-semibold text-gray-900">Goals</dt><dd class="text-gray-700">{{ overview.goals.join(', ') }}</dd></div>
      </dl>

      <!-- Check-ins, newest first -->
      <div v-if="checkIns.length" class="mt-8">
        <h2 class="text-lg font-semibold text-gray-900 mb-3">Check-ins this week</h2>
        <ul class="card divide-y divide-gray-100 text-sm">
          <li v-for="log in checkIns" :key="log.id" class="p-3 flex items-center justify-between gap-3">
            <span class="min-w-0">
              <span class="block font-medium text-gray-900">{{ parseIsoDate(log.log_date).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' }) }}</span>
              <span class="block text-gray-600">{{ describeReadiness(log) }}</span>
            </span>
            <span class="font-semibold tabular-nums flex-shrink-0" :class="(log.subjective_score ?? 10) <= 4 ? 'text-red-700' : 'text-gray-900'">{{ log.subjective_score ?? '?' }} of 10</span>
          </li>
        </ul>
      </div>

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

      <!-- Performance Trends -->
      <div class="mt-8">
        <PerformanceTrendsChart :athlete-id="athleteId" />
      </div>

      <!-- Personal bests: logged here or entered by the athlete at sign-up -->
      <div v-if="overview?.bests.length" class="mt-8">
        <h2 class="text-lg font-semibold text-gray-900 mb-3">Personal bests</h2>
        <ul class="card divide-y divide-gray-100">
          <li v-for="pb in overview.bests" :key="pb.id" class="p-3 flex items-center justify-between gap-3">
            <span class="min-w-0">
              <span class="block font-medium text-gray-900 break-words">{{ pb.exercise_name }}</span>
              <span class="block text-xs text-gray-600">{{ shortDate(pb.achieved_at) }}</span>
            </span>
            <span class="font-semibold text-gray-900 flex-shrink-0">{{ formatPbValue(pb.pb_type, pb.value) }}</span>
          </li>
        </ul>
      </div>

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
