<script setup lang="ts">
/** A quiet way out for an athlete who gets too many requests from one coach. It stops every kind of new request. */
import { onMounted, ref } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { fetchPause, PAUSE_DAYS, pauseRequests, shareDay } from '@/services/sharing'
import { reportError } from '@/utils/errorReporting'

const props = defineProps<{ coachId: string; name: string }>()
const me = useAuthStore().user!.id
const until = ref<string | null>(null)
const loaded = ref(false)
const choosing = ref(false)
const busy = ref(false)
const failed = ref(false)

onMounted(async () => {
  try {
    until.value = await fetchPause(me, props.coachId)
    loaded.value = true
  } catch (e) {
    reportError(e, 'PauseRequests')
  }
})

async function pause(days: (typeof PAUSE_DAYS)[number] | 0) {
  busy.value = true
  failed.value = false
  try {
    await pauseRequests(props.coachId, days)
    until.value = await fetchPause(me, props.coachId)
    choosing.value = false
  } catch (e) {
    reportError(e, 'PauseRequests')
    failed.value = true
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div v-if="loaded" class="text-sm">
    <div v-if="until" class="flex items-center justify-between gap-3">
      <span class="text-gray-700">New requests from {{ name }} are paused until {{ shareDay(until) }}.</span>
      <button type="button" class="btn-secondary btn-sm flex-shrink-0" :disabled="busy" @click="pause(0)">End pause</button>
    </div>
    <template v-else>
      <button type="button" class="min-h-[44px] flex items-center gap-1 font-medium text-summit-700" :aria-expanded="choosing" @click="choosing = !choosing">
        Pause new requests…
        <svg class="w-4 h-4 transition-transform" :class="choosing && 'rotate-180'" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7" /></svg>
      </button>
      <div v-if="choosing" class="space-y-2">
        <p class="text-gray-700">This covers every new request from {{ name }}, including documents and questionnaires. They will see that you paused them. You can end the pause at any time in Settings.</p>
        <div class="flex gap-2">
          <button v-for="d in PAUSE_DAYS" :key="d" type="button" class="btn-secondary btn-sm flex-1" :disabled="busy" @click="pause(d)">{{ d }} days</button>
        </div>
      </div>
    </template>
    <p v-if="failed" role="alert" class="mt-2 text-red-700">That did not go through. Try again.</p>
  </div>
</template>
