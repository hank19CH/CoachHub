<script setup lang="ts">
/** The last 30 days of check-ins: a line for the score, and each day's answers. */
import { computed, onMounted, ref, shallowRef } from 'vue'
import TrendChart from '@/components/progress/TrendChart.vue'
import { readinessService } from '@/services/readiness'
import { reportError } from '@/utils/errorReporting'
import { describeReadiness } from '@/utils/readiness'
import { LOW_READINESS } from '@/utils/progress'
import { addDays, parseIsoDate, today } from '@/utils/dates'

const props = defineProps<{ athleteId: string; own?: boolean }>()
const DAYS = 30
const FEW = 7
const logs = shallowRef<Awaited<ReturnType<typeof readinessService.getReadinessHistory>>>([])
const loaded = ref(false)
const all = ref(false)
const shown = computed(() => (all.value ? logs.value : logs.value.slice(0, FEW)))

onMounted(async () => {
  try {
    logs.value = await readinessService.getReadinessHistory(props.athleteId, DAYS)
    loaded.value = true
  } catch (e) {
    reportError(e, 'CheckInHistory')
  }
})

const dates = Array.from({ length: DAYS + 1 }, (_, i) => addDays(today(), i - DAYS))
const scores = computed(() => {
  const byDay = new Map(logs.value.map(l => [l.log_date, l.subjective_score]))
  return dates.map(d => byDay.get(d) ?? null)
})
const short = (d: string) => parseIsoDate(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
const long = (d: string) => parseIsoDate(d).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' })
</script>

<template>
  <section v-if="loaded && (logs.length || own)">
    <h2 class="text-lg font-semibold text-gray-900 mb-3">Check-ins, last {{ DAYS }} days</h2>
    <p v-if="!logs.length" class="card p-4 text-sm text-gray-600">Check in from the Today view and your history builds up here.</p>
    <template v-else>
      <div v-if="logs.length > 1" class="card p-4 mb-3">
        <p class="text-sm text-gray-600 mb-3">Readiness, out of 10</p>
        <TrendChart type="line" :labels="dates.map(short)" :values="scores" :min="0" :max="10"
          :summary="`Readiness out of 10: ${[...logs].reverse().map(l => `${short(l.log_date)}, ${l.subjective_score ?? 'no score'}`).join('; ')}`" />
      </div>
      <ul class="card divide-y divide-gray-100 text-sm">
        <li v-for="log in shown" :key="log.id" class="p-3 flex items-center justify-between gap-3">
          <span class="min-w-0">
            <span class="block font-medium text-gray-900">{{ long(log.log_date) }}</span>
            <span class="block text-gray-600">{{ describeReadiness(log) }}</span>
          </span>
          <span class="font-semibold tabular-nums flex-shrink-0" :class="(log.subjective_score ?? 10) <= LOW_READINESS ? 'text-red-700' : 'text-gray-900'">{{ log.subjective_score ?? '?' }} of 10</span>
        </li>
      </ul>
      <button v-if="logs.length > FEW" class="btn-secondary w-full mt-3" @click="all = !all">{{ all ? 'Show fewer' : `Show all ${logs.length}` }}</button>
    </template>
  </section>
</template>
