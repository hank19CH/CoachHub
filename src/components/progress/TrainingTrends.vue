<script setup lang="ts">
/** Sessions per week, and how one chosen exercise has moved. For the athlete, and for their coach. */
import { computed, onMounted, ref } from 'vue'
import TrendChart from '@/components/progress/TrendChart.vue'
import { fetchLoggedSessions } from '@/services/progress'
import { exerciseTrends, sessionsPerWeek, type LoggedSession } from '@/utils/progress'
import { isoDate, parseIsoDate, today } from '@/utils/dates'
import { formatPbValue } from '@/utils/setResults'

const props = defineProps<{ athleteId: string; own?: boolean }>()

const sessions = ref<LoggedSession[]>([])
const state = ref<'loading' | 'ready' | 'failed'>('loading')
const chosen = ref('')

onMounted(load)
async function load() {
  state.value = 'loading'
  try {
    sessions.value = await fetchLoggedSessions(props.athleteId)
    chosen.value = trends.value[0]?.key ?? ''
    state.value = 'ready'
  } catch (e) {
    console.error('Error loading training trends:', e)
    state.value = 'failed'
  }
}

const weeks = computed(() => sessionsPerWeek(sessions.value.map(s => isoDate(new Date(s.completed_at))), today()))
const lastWeeks = computed(() => weeks.value.reduce((n, w) => n + w.count, 0))
const trends = computed(() => exerciseTrends(sessions.value))
const trend = computed(() => trends.value.find(t => t.key === chosen.value) ?? null)
const pretty = (v: number) => formatPbValue(trend.value!.type, Math.round(v * 100) / 100)
const day = (d: string) => parseIsoDate(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
const change = computed(() => {
  const p = trend.value!.points
  return `${pretty(p[0]!.value)} on ${day(p[0]!.day)}, ${pretty(p[p.length - 1]!.value)} on ${day(p[p.length - 1]!.day)}`
})
</script>

<template>
  <section>
    <h2 class="text-lg font-semibold text-gray-900 mb-3">Training over time</h2>
    <div v-if="state === 'loading'" class="card h-48 animate-pulse bg-gray-100"></div>
    <div v-else-if="state === 'failed'" class="card p-4 flex items-center justify-between gap-3 text-sm text-gray-700">
      This could not be loaded. <button class="btn-secondary btn-sm" @click="load">Try again</button>
    </div>
    <p v-else-if="!sessions.length" class="card p-4 text-sm text-gray-600">
      {{ own ? 'Finish your first session and your progress starts here.' : 'Progress shows here after the first finished session.' }}
    </p>
    <div v-else class="space-y-4">
      <div class="card p-4">
        <h3 class="font-medium text-gray-900">Sessions per week</h3>
        <p class="text-sm text-gray-600 mb-3">{{ lastWeeks }} in the last 12 weeks</p>
        <TrendChart type="bar" whole :labels="weeks.map(w => day(w.week))" :values="weeks.map(w => w.count)"
          :summary="`Sessions per week: ${weeks.map(w => `${day(w.week)}, ${w.count}`).join('; ')}`" />
      </div>
      <div class="card p-4">
        <label for="trend-exercise" class="font-medium text-gray-900">Results by exercise</label>
        <template v-if="trend">
          <select id="trend-exercise" v-model="chosen" class="input text-sm mt-2">
            <option v-for="t in trends" :key="t.key" :value="t.key">{{ t.name }}</option>
          </select>
          <p class="text-sm text-gray-600 my-3">
            {{ change }}. {{ trend.type === 'time' ? 'Best time each day, lower is faster.' : 'Heaviest weight each day.' }}
          </p>
          <TrendChart type="line" :labels="trend.points.map(p => day(p.day))" :values="trend.points.map(p => p.value)" :format="pretty"
            :summary="`${trend.name}: ${trend.points.map(p => `${day(p.day)}, ${pretty(p.value)}`).join('; ')}`" />
        </template>
        <p v-else class="text-sm text-gray-600 mt-1">Log a weight or a timed distance on two different days to compare them here.</p>
      </div>
    </div>
  </section>
</template>
