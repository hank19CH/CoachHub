<script setup lang="ts">
/** The athlete's finished sessions, newest first, marking the ones the coach has replied to. */
import { onMounted, ref } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { fetchRecentResults, type SessionResult } from '@/services/results'
import { reportError } from '@/utils/errorReporting'

const PAGE = 5
const authStore = useAuthStore()
const results = ref<SessionResult[]>([])
const more = ref(false)

async function loadMore() {
  try {
    const page = await fetchRecentResults(authStore.user!.id, results.value.length, PAGE)
    results.value.push(...page)
    more.value = page.length === PAGE
  } catch (e) {
    reportError(e, 'RecentResults')
  }
}
onMounted(loadMore)

const day = (r: SessionResult) =>
  new Date(r.completed_at).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
</script>

<template>
  <section v-if="results.length">
    <h2 class="text-xl font-bold text-gray-900 mb-4">Finished</h2>
    <div class="space-y-3">
      <router-link
        v-for="r in results"
        :key="r.id"
        :to="`/athlete/results/${r.assignment_id}`"
        class="block bg-white rounded-xl shadow-sm border border-gray-200 p-4 hover:shadow-md"
      >
        <p class="text-sm text-gray-600">Done {{ day(r) }}</p>
        <h3 class="font-semibold text-gray-900 break-words">{{ r.assignment?.workout?.name ?? 'Workout' }}</h3>
        <p v-if="r.coach_feedback" class="mt-1 text-sm text-summit-800 line-clamp-2">
          <span class="font-semibold">{{ r.assignment?.coach?.display_name ?? 'Coach' }}:</span> {{ r.coach_feedback }}
        </p>
      </router-link>
    </div>
    <button v-if="more" class="btn-secondary w-full mt-3" @click="loadMore">Show more</button>
  </section>
</template>
