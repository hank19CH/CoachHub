<script setup lang="ts">
/** Today's check-in: one tap says how ready the athlete is, four more add detail. Coaches see it on their dashboard. */
import { computed, onMounted, ref } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { readinessService } from '@/services/readiness'
import { reportError } from '@/utils/errorReporting'
import { isoDate } from '@/utils/dates'
import { describeReadiness } from '@/utils/readiness'
import ScaleTaps from '@/components/athlete/ScaleTaps.vue'
import type { Database } from '@/types/database'

type Log = Database['public']['Tables']['readiness_logs']['Row']

const authStore = useAuthStore()
const today = isoDate(new Date())
const log = ref<Log | null>(null)
const loaded = ref(false)
const editing = ref(false)
const saving = ref(false)

/** Null means not answered; it is stored that way, never as a guess */
const form = ref<Record<'subjective_score' | 'sleep_quality' | 'energy_level' | 'muscle_soreness' | 'stress_level', number | null>>({
  subjective_score: null, sleep_quality: null, energy_level: null, muscle_soreness: null, stress_level: null,
})
const summary = computed(() => (log.value ? describeReadiness(log.value) : ''))

onMounted(async () => {
  log.value = await readinessService.getTodayLog(authStore.user!.id)
  editing.value = !log.value
  loaded.value = true
})

function edit() {
  const l = log.value!
  form.value = {
    subjective_score: l.subjective_score, sleep_quality: l.sleep_quality, energy_level: l.energy_level,
    muscle_soreness: l.muscle_soreness, stress_level: l.stress_level,
  }
  editing.value = true
}

async function save() {
  if (!form.value.subjective_score) return
  saving.value = true
  try {
    log.value = await readinessService.submitReadinessLog({
      athlete_id: authStore.user!.id, log_date: today, source: 'manual', ...form.value,
    })
    editing.value = false
  } catch (e) {
    reportError(e, 'ReadinessCheckIn')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <section v-if="loaded" class="card p-4" aria-label="Today's check-in">
    <div v-if="!editing" class="flex items-center justify-between gap-3">
      <div class="min-w-0">
        <h2 class="font-semibold text-gray-900">Checked in: ready {{ log?.subjective_score }} of 10</h2>
        <p v-if="summary" class="text-sm text-gray-600">{{ summary }}</p>
      </div>
      <button class="btn-secondary btn-sm flex-shrink-0" @click="edit">Change</button>
    </div>
    <form v-else class="space-y-4" @submit.prevent="save">
      <ScaleTaps v-model="form.subjective_score" label="How ready do you feel to train today?" :max="10" low="Not at all" high="Fully" />
      <template v-if="form.subjective_score">
        <p class="text-sm text-gray-600">Add detail if you like, then save. Your coach can see this.</p>
        <ScaleTaps v-model="form.sleep_quality" label="Sleep" :max="5" low="Poor" high="Great" />
        <ScaleTaps v-model="form.energy_level" label="Energy" :max="5" low="Drained" high="Full" />
        <ScaleTaps v-model="form.muscle_soreness" label="Soreness" :max="5" low="None" high="Very sore" />
        <ScaleTaps v-model="form.stress_level" label="Stress" :max="5" low="None" high="Very high" />
        <button type="submit" class="btn-primary w-full" :disabled="saving">{{ saving ? 'Saving...' : 'Save check-in' }}</button>
      </template>
    </form>
  </section>
</template>
