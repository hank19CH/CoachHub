<script setup lang="ts">
/** For a coach: the documents this athlete shares with them, and a way to ask for one. */
import { computed, onMounted, ref } from 'vue'
import { useAuthStore } from '@/stores/auth'
import BottomSheet from '@/components/ui/BottomSheet.vue'
import DocumentCard from '@/components/documents/DocumentCard.vue'
import { closeRequest, fetchLastRequest, fetchSharedDocuments, requestDocument, type AthleteDocument, type DocumentRequest } from '@/services/documents'
import { shareDay } from '@/services/sharing'
import { reportError } from '@/utils/errorReporting'

const props = defineProps<{ athleteId: string; name: string }>()
const me = useAuthStore().user!.id
const docs = ref<AthleteDocument[]>([])
const last = ref<DocumentRequest | null>(null)
const loaded = ref(false)
const asking = ref(false)
const what = ref('')
const reason = ref('')
const busy = ref(false)
const error = ref('')

const load = async () => {
  ;[docs.value, last.value] = await Promise.all([fetchSharedDocuments(props.athleteId), fetchLastRequest(props.athleteId, me)])
}
onMounted(async () => {
  try {
    await load()
    loaded.value = true
  } catch (e) {
    reportError(e, 'SharedDocuments')
  }
})

const waiting = computed(() => !!last.value && !last.value.closed_at)
// The database refuses another ask for 30 days after a no
const until = computed(() => (last.value?.closed_as === 'declined' ? new Date(new Date(last.value.closed_at!).getTime() + 30 * 86_400_000) : null))
const canAsk = computed(() => !waiting.value && (!until.value || until.value < new Date()))

async function run(action: () => Promise<unknown>) {
  busy.value = true
  error.value = ''
  try {
    await action()
    await load()
    asking.value = false
    what.value = reason.value = ''
  } catch (e) {
    reportError(e, 'SharedDocuments')
    error.value = 'That did not go through. Try again.'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section v-if="loaded">
    <div class="flex items-center justify-between gap-3 mb-3">
      <h2 class="text-lg font-semibold text-gray-900">Documents</h2>
      <button v-if="canAsk" class="btn-secondary btn-sm" @click="asking = true">Ask for one</button>
    </div>
    <div v-if="waiting" class="card p-3 mb-3 flex items-center justify-between gap-3">
      <span class="min-w-0 text-sm text-gray-700 break-words">You asked for "{{ last!.what }}" on {{ shareDay(last!.created_at) }}. Waiting for an answer.</span>
      <button class="btn-secondary btn-sm flex-shrink-0" :disabled="busy" @click="run(() => closeRequest(last!.id))">Take back</button>
    </div>
    <p v-else-if="until && !canAsk" class="text-sm text-gray-600 mb-3">{{ name }} said no to your last request. You can ask again after {{ shareDay(until.toISOString()) }}.</p>
    <div v-if="docs.length" class="space-y-3"><DocumentCard v-for="d in docs" :key="d.id" :doc="d" /></div>
    <p v-else class="text-sm text-gray-600">{{ name }} hasn't shared any documents with you.</p>
    <p v-if="error && !asking" role="alert" class="mt-2 text-sm text-red-700">{{ error }}</p>

    <BottomSheet v-if="asking" title="Ask for a document" @close="asking = false">
      <form class="space-y-4" @submit.prevent="run(() => requestDocument(athleteId, what, reason))">
        <div><label for="ask-what" class="label">What you need</label><input id="ask-what" v-model="what" required maxlength="120" class="input" placeholder="Your physical therapist's latest advice" /></div>
        <div>
          <label for="ask-why" class="label">Why you need it</label>
          <textarea id="ask-why" v-model="reason" required rows="2" maxlength="300" class="input"></textarea>
          <p class="helper-text">{{ name }} sees this and decides. Ask only for what you need to plan their training.</p>
        </div>
        <p v-if="error" role="alert" class="text-sm text-red-700">{{ error }}</p>
        <button type="submit" class="btn-primary w-full" :disabled="busy || !what.trim() || !reason.trim()">{{ busy ? 'Sending...' : 'Ask' }}</button>
      </form>
    </BottomSheet>
  </section>
</template>
