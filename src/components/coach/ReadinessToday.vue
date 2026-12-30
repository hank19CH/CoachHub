<script setup lang="ts">
/** The newest check-in from each athlete since yesterday, lowest first so the coach sees who needs a word. */
import { onMounted, ref } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { readinessService, type AthleteReadiness } from '@/services/readiness'
import { reportError } from '@/utils/errorReporting'
import { describeReadiness } from '@/utils/readiness'
import { isoDate } from '@/utils/dates'

const authStore = useAuthStore()
const today = isoDate(new Date())
const logs = ref<AthleteReadiness[]>([])

onMounted(async () => {
  try {
    logs.value = await readinessService.getCoachAthletesReadiness(authStore.user!.id)
  } catch (e) {
    reportError(e, 'ReadinessToday')
  }
})
</script>

<template>
  <section v-if="logs.length">
    <h2 class="text-lg font-semibold text-gray-900 mb-3">Check-ins</h2>
    <ul class="card divide-y divide-gray-100">
      <li v-for="log in logs" :key="log.id">
        <router-link :to="`/coach/athletes/${log.athlete_id}`" class="flex items-center justify-between gap-3 p-3 hover:bg-gray-50">
          <span class="min-w-0">
            <span class="block font-medium text-gray-900 truncate">{{ log.athlete?.display_name ?? 'Athlete' }}</span>
            <span class="block text-sm text-gray-600">
              {{ [log.log_date === today ? '' : 'Yesterday', describeReadiness(log)].filter(Boolean).join(': ') || 'No detail' }}
            </span>
          </span>
          <span class="flex-shrink-0 font-semibold tabular-nums" :class="(log.subjective_score ?? 10) <= 4 ? 'text-red-700' : 'text-gray-900'">
            {{ log.subjective_score ?? '?' }} of 10
          </span>
        </router-link>
      </li>
    </ul>
  </section>
</template>
