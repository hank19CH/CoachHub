<script setup lang="ts">
/** Today's check-in: one tap says how ready the athlete is, four more add detail. Nothing is kept until they agree, and
 * a coach sees it only if they share it. */
import { computed, onMounted, ref } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { readinessService } from '@/services/readiness'
import { agreeToCheckIns, fetchNotices, fetchShares, hasAgreedToCheckIns } from '@/services/sharing'
import { fetchMyCoaches } from '@/services/account'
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
const agreed = ref(false)
const notice = ref('')
const hasCoach = ref(false)
const sharedWith = ref<string[]>([])

/** Null means not answered; it is stored that way, never as a guess */
const form = ref<Record<'subjective_score' | 'sleep_quality' | 'energy_level' | 'muscle_soreness' | 'stress_level', number | null>>({
  subjective_score: null, sleep_quality: null, energy_level: null, muscle_soreness: null, stress_level: null,
})
const summary = computed(() => (log.value ? describeReadiness(log.value) : ''))

onMounted(async () => {
  const me = authStore.user!.id
  try {
    const [today, yes, coaches, shares] = await Promise.all([
      readinessService.getTodayLog(me), hasAgreedToCheckIns(me), fetchMyCoaches(me),
      fetchShares({ athlete_id: me, kind: 'check_ins', status: 'approved' }),
    ])
    log.value = today
    agreed.value = yes
    hasCoach.value = coaches.length > 0
    sharedWith.value = coaches.filter(c => shares.some(s => s.coach_id === c.id)).map(c => c.display_name)
    if (!yes) notice.value = (await fetchNotices()).keep_check_ins
    editing.value = !today
    loaded.value = true
  } catch (e) {
    reportError(e, 'ReadinessCheckIn')
  }
})

async function agree() {
  saving.value = true
  try {
    await agreeToCheckIns(notice.value)
    agreed.value = true
  } catch (e) {
    reportError(e, 'ReadinessCheckIn')
  } finally {
    saving.value = false
  }
}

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
    <div v-if="!agreed" class="space-y-3">
      <h2 class="font-semibold text-gray-900">Start a daily check-in?</h2>
      <p class="text-sm text-gray-700">{{ notice }}</p>
      <router-link to="/privacy/health" class="block text-sm font-medium text-summit-700">How we handle health information</router-link>
      <button class="btn-primary w-full" :disabled="saving" @click="agree">Yes, keep my check-ins</button>
    </div>
    <div v-else-if="!editing" class="flex items-center justify-between gap-3">
      <div class="min-w-0">
        <h2 class="font-semibold text-gray-900">Checked in: ready {{ log?.subjective_score }} of 10</h2>
        <p v-if="summary" class="text-sm text-gray-600">{{ summary }}</p>
      </div>
      <button class="btn-secondary btn-sm flex-shrink-0" @click="edit">Change</button>
    </div>
    <form v-else class="space-y-4" @submit.prevent="save">
      <ScaleTaps v-model="form.subjective_score" label="How ready do you feel to train today?" :max="10" low="Not at all" high="Fully" />
      <template v-if="form.subjective_score">
        <p class="text-sm text-gray-600">
          Add detail if you like, then save.
          {{ sharedWith.length ? `Shared with ${sharedWith.join(' and ')}.` : 'Only you see this.' }}
          <router-link v-if="hasCoach" to="/settings/sharing" class="font-medium text-summit-700">Change</router-link>
        </p>
        <ScaleTaps v-model="form.sleep_quality" label="Sleep" :max="5" low="Poor" high="Great" />
        <ScaleTaps v-model="form.energy_level" label="Energy" :max="5" low="Drained" high="Full" />
        <ScaleTaps v-model="form.muscle_soreness" label="Soreness" :max="5" low="None" high="Very sore" />
        <ScaleTaps v-model="form.stress_level" label="Stress" :max="5" low="None" high="Very high" />
        <button type="submit" class="btn-primary w-full" :disabled="saving">{{ saving ? 'Saving...' : 'Save check-in' }}</button>
      </template>
    </form>
  </section>
</template>
