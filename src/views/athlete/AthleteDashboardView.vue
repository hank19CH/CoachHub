<script setup lang="ts">
import { isoDate } from '@/utils/dates'
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { assignmentsService } from '@/services/assignments'
import type { Assignment } from '@/services/assignments'
import AssignmentCard from '@/components/athlete/AssignmentCard.vue'
import SessionRow from '@/components/athlete/SessionRow.vue'
import WorkoutPreviewModal from '@/components/athlete/WorkoutPreviewModal.vue'
import ReadinessCheckIn from '@/components/athlete/ReadinessCheckIn.vue'
import WelcomeCards from '@/components/athlete/WelcomeCards.vue'
import AccessRequests from '@/components/athlete/AccessRequests.vue'
import DueQuestionnaires from '@/components/questionnaires/DueQuestionnaires.vue'
import RecentResults from '@/components/athlete/RecentResults.vue'
import ShareMoments from '@/components/social/ShareMoments.vue'
import ProgressStats from '@/components/athlete/ProgressStats.vue'
import TrainingTrends from '@/components/progress/TrainingTrends.vue'
import CheckInHistory from '@/components/progress/CheckInHistory.vue'
import PersonalBests from '@/components/progress/PersonalBests.vue'

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()

// In the address, so links can open the progress view and Back works
const view = computed(() => (route.query.view === 'progress' ? 'progress' : 'today'))
const views = [{ id: 'today', label: 'Today' }, { id: 'progress', label: 'Progress' }]

// State
const selectedDate = ref<string>(isoDate(new Date()))
const assignments = ref<Assignment[]>([])
const upcomingAssignments = ref<Assignment[]>([])
const missedAssignments = ref<Assignment[]>([])
const loading = ref(true)
const error = ref<string | null>(null)
const selectedAssignment = ref<Assignment | null>(null)
const isModalOpen = ref(false)

// Computed
const isToday = computed(() => {
  return selectedDate.value === isoDate(new Date())
})

const formattedDate = computed(() => {
  const date = new Date(selectedDate.value + 'T00:00:00')
  return date.toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  })
})

const greeting = computed(() => {
  const hour = new Date().getHours()
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
})

// Methods
async function loadAssignments() {
  if (!authStore.user?.id) return

  loading.value = true
  error.value = null

  try {
    const data = await assignmentsService.fetchAssignmentsForDate(
      authStore.user.id,
      selectedDate.value
    )
    assignments.value = data
  } catch (err) {
    console.error('Failed to load assignments:', err)
    error.value = 'Failed to load workouts. Please try again.'
  } finally {
    loading.value = false
  }
}

async function loadUpcoming() {
  if (!authStore.user?.id || !isToday.value) return

  try {
    ;[upcomingAssignments.value, missedAssignments.value] = await Promise.all([
      assignmentsService.fetchUpcomingAssignments(authStore.user.id),
      assignmentsService.fetchMissedAssignments(authStore.user.id),
    ])
  } catch (err) {
    console.error('Failed to load upcoming assignments:', err)
  }
}

function previousDay() {
  const date = new Date(selectedDate.value + 'T00:00:00')
  date.setDate(date.getDate() - 1)
  selectedDate.value = isoDate(date)
}

function nextDay() {
  const date = new Date(selectedDate.value + 'T00:00:00')
  date.setDate(date.getDate() + 1)
  selectedDate.value = isoDate(date)
}

function goToToday() {
  selectedDate.value = isoDate(new Date())
}

function viewDetails(assignment: Assignment) {
  selectedAssignment.value = assignment
  isModalOpen.value = true
}

function closeModal() {
  isModalOpen.value = false
  selectedAssignment.value = null
}

/** A session changed day: refresh every list it could have left or joined */
function handleMoved() {
  loadAssignments()
  loadUpcoming()
}

function startWorkout(assignment: Assignment) {
  router.push(`/athlete/workout/${assignment.id}`)
}

// Watchers
watch(selectedDate, () => {
  loadAssignments()
  if (isToday.value) {
    loadUpcoming()
  } else {
    upcomingAssignments.value = []
  }
})

// Lifecycle
onMounted(() => {
  loadAssignments()
  loadUpcoming()
})
</script>

<template>
  <div class="min-h-screen bg-gray-50 pb-20">
    <!-- Header -->
    <div class="bg-white border-b border-gray-200">
      <div class="max-w-2xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        <!-- Greeting -->
        <div class="mb-6">
          <h1 class="text-3xl font-bold text-gray-900">
            {{ greeting }}, {{ authStore.profile?.display_name?.split(' ')[0] || 'Athlete' }}!
          </h1>
          <p class="text-gray-600 mt-1">Only you see this page. <router-link to="/settings/sharing" class="font-medium text-summit-700">What your coaches see</router-link></p>
        </div>

        <nav class="grid grid-cols-2 gap-1 p-1 bg-gray-100 rounded-xl" aria-label="Dashboard views">
          <router-link
            v-for="v in views"
            :key="v.id"
            :to="{ query: v.id === 'today' ? {} : { view: v.id } }"
            class="min-h-[44px] flex items-center justify-center rounded-lg text-sm font-semibold"
            :class="view === v.id ? 'bg-white text-summit-800 shadow-sm' : 'text-gray-600 hover:text-gray-900'"
            :aria-current="view === v.id ? 'page' : undefined"
          >
            {{ v.label }}
          </router-link>
        </nav>

        <!-- Date Navigation -->
        <div v-if="view === 'today'" class="mt-6">
        <div class="flex items-center gap-3">
          <button
            @click="previousDay"
            class="p-2 rounded-lg hover:bg-gray-100 transition-colors"
          >
            <svg class="w-5 h-5 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7" />
            </svg>
          </button>

          <input
            v-model="selectedDate"
            type="date"
            class="flex-1 px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-summit-500"
          />

          <button
            @click="nextDay"
            class="p-2 rounded-lg hover:bg-gray-100 transition-colors"
          >
            <svg class="w-5 h-5 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7" />
            </svg>
          </button>

          <button
            v-if="!isToday"
            @click="goToToday"
            class="px-4 py-2 bg-summit-600 text-white rounded-lg font-medium hover:bg-summit-700 transition-colors"
          >
            Today
          </button>
        </div>

        <p class="text-gray-600 mt-3">{{ formattedDate }}</p>
        </div>
      </div>
    </div>

    <div v-if="view === 'progress'" class="max-w-2xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      <ProgressStats />
      <TrainingTrends :athlete-id="authStore.user!.id" own />
      <PersonalBests :athlete-id="authStore.user!.id" own />
      <CheckInHistory :athlete-id="authStore.user!.id" own />
    </div>

    <!-- Main Content -->
    <div v-else class="max-w-2xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <WelcomeCards class="mb-8" />
      <AccessRequests class="mb-8" />
      <DueQuestionnaires v-if="isToday" class="mb-8" />
      <ReadinessCheckIn v-if="isToday" class="mb-8" />
      <!-- Loading State -->
      <div v-if="loading" class="flex justify-center items-center py-20">
        <div class="animate-spin rounded-full h-12 w-12 border-b-2 border-summit-600"></div>
      </div>

      <!-- Error State -->
      <div v-else-if="error" class="text-center py-20">
        <svg class="w-16 h-16 text-red-400 mx-auto mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
        <p class="text-gray-600 mb-4">{{ error }}</p>
        <button
          @click="loadAssignments"
          class="px-4 py-2 bg-summit-600 text-white rounded-lg font-medium hover:bg-summit-700 transition-colors"
        >
          Try Again
        </button>
      </div>

      <!-- Empty State -->
      <div v-else-if="assignments.length === 0" class="text-center py-10">
        <svg class="w-20 h-20 text-gray-300 mx-auto mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
        </svg>
        <h3 class="text-xl font-semibold text-gray-700 mb-2">No Workouts Scheduled</h3>
        <p class="text-gray-500">
          {{ isToday ? 'Enjoy your rest day!' : 'No workouts assigned for this date.' }}
        </p>
      </div>

      <!-- Assignments Grid -->
      <div v-else>
        <h2 class="text-xl font-bold text-gray-900 mb-4">
          {{ isToday ? "Today's Workouts" : 'Scheduled Workouts' }}
        </h2>
        <div class="space-y-4">
          <AssignmentCard
            v-for="assignment in assignments"
            :key="assignment.id"
            :assignment="assignment"
            @view-details="viewDetails(assignment)"
            @start-workout="startWorkout(assignment)"
            @moved="handleMoved"
          />
        </div>
      </div>

      <!-- Missed and upcoming sessions: each can be opened or moved -->
      <template v-if="isToday">
        <section
          v-for="list in [
            { title: 'Not Done Yet', items: missedAssignments },
            { title: 'Coming Up', items: upcomingAssignments },
          ]"
          v-show="list.items.length > 0"
          :key="list.title"
          class="mt-12"
        >
          <h2 class="text-xl font-bold text-gray-900 mb-4">{{ list.title }}</h2>
          <div class="space-y-3">
            <SessionRow
              v-for="assignment in list.items"
              :key="assignment.id"
              :assignment="assignment"
              @open="startWorkout(assignment)"
              @moved="handleMoved"
            />
          </div>
        </section>
        <ShareMoments class="mt-12" />
        <RecentResults class="mt-12" />
      </template>
    </div>

    <!-- Workout Preview Modal -->
    <WorkoutPreviewModal
      :is-open="isModalOpen"
      :assignment="selectedAssignment"
      @close="closeModal"
      @start-workout="startWorkout(selectedAssignment!)"
    />
  </div>
</template>
