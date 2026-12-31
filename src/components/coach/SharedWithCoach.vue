<script setup lang="ts">
/** What this athlete shares beyond the coach's own sessions, and a way to ask for the rest. */
import { computed, onMounted, ref } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { fetchPause, fetchShares, requestAccess, shareDay, SHARE_KINDS, SHARE_LABELS, type Share, type ShareKind } from '@/services/sharing'
import { reportError } from '@/utils/errorReporting'

const props = defineProps<{ athleteId: string; name: string }>()
const me = useAuthStore().user!.id
const shares = ref<Share[]>([])
const paused = ref<string | null>(null)
const loaded = ref(false)
const busy = ref(false)
const error = ref('')

const load = async () => {
  ;[shares.value, paused.value] = await Promise.all([fetchShares({ athlete_id: props.athleteId, coach_id: me }), fetchPause(props.athleteId, me)])
}
onMounted(async () => {
  try {
    await load()
    loaded.value = true
  } catch (e) {
    reportError(e, 'SharedWithCoach')
  }
})

const rows = computed(() => SHARE_KINDS.map(kind => {
  const mine = shares.value.filter(s => s.kind === kind)
  const open = mine.find(s => !s.closed_at)
  if (open) return { kind, canAsk: false, text: open.status === 'approved' ? `Shared since ${shareDay(open.answered_at)}` : `Asked ${shareDay(open.requested_at)}, waiting for an answer` }
  const no = mine.find(s => s.status === 'declined' || s.status === 'stopped')
  return { kind, canAsk: !paused.value, text: no ? `Not shared. They ${no.status === 'declined' ? 'said no' : 'stopped sharing'} on ${shareDay(no.closed_at)}` : 'Not shared' }
}))

async function ask(kind: ShareKind) {
  busy.value = true
  error.value = ''
  try {
    await requestAccess(props.athleteId, kind)
    await load()
  } catch (e) {
    reportError(e, 'SharedWithCoach')
    error.value = 'Your request was not sent. Try again.'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section v-if="loaded">
    <h2 class="text-lg font-semibold text-gray-900 mb-1">Shared with you</h2>
    <p class="text-sm text-gray-600 mb-3">You see the sessions you set. {{ name }} decides on anything more.</p>
    <p v-if="paused" class="text-sm text-gray-700 mb-3">{{ name }} has paused new requests until {{ shareDay(paused) }}.</p>
    <ul class="card divide-y divide-gray-100">
      <li v-for="r in rows" :key="r.kind" class="p-3 flex items-center justify-between gap-3">
        <span class="min-w-0">
          <span class="block font-medium text-gray-900">{{ SHARE_LABELS[r.kind] }}</span>
          <span class="block text-sm text-gray-600">{{ r.text }}</span>
        </span>
        <button v-if="r.canAsk" class="btn-secondary btn-sm flex-shrink-0" :disabled="busy" :aria-label="`Ask to see ${SHARE_LABELS[r.kind].toLowerCase()}`" @click="ask(r.kind)">Ask</button>
      </li>
    </ul>
    <p v-if="error" role="alert" class="mt-2 text-sm text-red-700">{{ error }}</p>
  </section>
</template>
