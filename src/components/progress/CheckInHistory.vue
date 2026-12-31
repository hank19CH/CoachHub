<script setup lang="ts">
/** The last 30 days of check-ins: a line for the score, and each day's answers. The athlete can delete one, or all of them. */
import { computed, onMounted, ref, shallowRef } from 'vue'
import TrendChart from '@/components/progress/TrendChart.vue'
import { readinessService } from '@/services/readiness'
import { stopCheckIns } from '@/services/sharing'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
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

/** A check-in to delete, or 'all' */
const deleting = shallowRef<(typeof logs.value)[number] | 'all' | null>(null)
const busy = ref(false)
const failed = ref(false)
async function confirmDelete() {
  const target = deleting.value!
  busy.value = true
  failed.value = false
  try {
    if (target === 'all') await stopCheckIns()
    else await readinessService.deleteCheckIn(target.id)
    logs.value = target === 'all' ? [] : logs.value.filter(l => l.id !== target.id)
  } catch (e) {
    reportError(e, 'CheckInHistory')
    failed.value = true
  } finally {
    busy.value = false
    deleting.value = null
  }
}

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
          <span class="flex items-center gap-3 flex-shrink-0">
          <span class="font-semibold tabular-nums" :class="(log.subjective_score ?? 10) <= LOW_READINESS ? 'text-red-700' : 'text-gray-900'">{{ log.subjective_score ?? '?' }} of 10</span>
          <button v-if="own" class="min-h-[44px] px-2 text-sm font-medium text-red-700" :aria-label="`Delete the check-in from ${long(log.log_date)}`" @click="deleting = log">Delete</button>
          </span>
        </li>
      </ul>
      <button v-if="logs.length > FEW" class="btn-secondary w-full mt-3" @click="all = !all">{{ all ? 'Show fewer' : `Show all ${logs.length}` }}</button>
    </template>
    <template v-if="own">
      <p v-if="failed" role="alert" class="mt-2 text-sm text-red-700">That was not deleted. Try again.</p>
      <button class="mt-3 min-h-[44px] text-sm font-medium text-red-700" @click="deleting = 'all'">Delete all my check-ins and stop</button>
      <ConfirmDialog :open="!!deleting" :loading="busy" confirm-text="Delete"
        :title="deleting === 'all' ? 'Delete all your check-ins?' : 'Delete this check-in?'"
        :message="deleting === 'all' ? 'Every check-in you have made is deleted, including older ones, and sharing them stops. If a coach could see them, we ask them to delete any copies. You can start again later.' : 'It is removed for you and for any coach you share check-ins with. If a coach could see it, we ask them to delete any copies.'"
        @confirm="confirmDelete" @cancel="deleting = null" />
    </template>
  </section>
</template>
