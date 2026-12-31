<script setup lang="ts">
/** Every personal best, newest first. A coach gets the ones from their own sessions, or all once shared. */
import { computed, onMounted, ref } from 'vue'
import { fetchPersonalBests, type PersonalBest } from '@/services/progress'
import { formatPbValue } from '@/utils/setResults'
import { reportError } from '@/utils/errorReporting'

const props = defineProps<{ athleteId: string; own?: boolean }>()
const FEW = 5
const bests = ref<PersonalBest[]>([])
const loaded = ref(false)
const all = ref(false)
const shown = computed(() => (all.value ? bests.value : bests.value.slice(0, FEW)))

onMounted(async () => {
  try {
    bests.value = await fetchPersonalBests(props.athleteId)
    loaded.value = true
  } catch (e) {
    reportError(e, 'PersonalBests')
  }
})
const day = (d: string) => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
</script>

<template>
  <section v-if="loaded && (bests.length || own)">
    <h2 class="text-lg font-semibold text-gray-900 mb-3">Personal bests</h2>
    <p v-if="!bests.length" class="card p-4 text-sm text-gray-600">Your heaviest weights and fastest times are kept here as you log them.</p>
    <ul v-else class="card divide-y divide-gray-100">
      <li v-for="pb in shown" :key="pb.id" class="p-3 flex items-center justify-between gap-3">
        <span class="min-w-0">
          <span class="block font-medium text-gray-900 break-words">{{ pb.exercise_name }}</span>
          <span class="block text-xs text-gray-600">{{ day(pb.achieved_at) }}{{ pb.source === 'self_reported' ? ', self-reported' : '' }}</span>
        </span>
        <span class="font-semibold text-gray-900 flex-shrink-0">{{ formatPbValue(pb.pb_type, Number(pb.value)) }}</span>
      </li>
    </ul>
    <button v-if="bests.length > FEW" class="btn-secondary w-full mt-3" @click="all = !all">{{ all ? 'Show fewer' : `Show all ${bests.length}` }}</button>
    <p v-if="own && bests.length" class="mt-2 text-sm text-gray-600">
      Private to you, the coach whose session it came from, and coaches you share your bests with. <router-link to="/profile" class="font-medium text-summit-700">Choose which to show on your profile</router-link>
    </p>
  </section>
</template>
