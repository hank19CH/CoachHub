<script setup lang="ts">
/** The athlete's own library: requests from coaches, their documents with who can see each, and questionnaire answers. */
import { computed, onMounted, ref } from 'vue'
import { useAuthStore } from '@/stores/auth'
import PageHeader from '@/components/ui/PageHeader.vue'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import PauseRequests from '@/components/athlete/PauseRequests.vue'
import DocumentCard from '@/components/documents/DocumentCard.vue'
import { fetchMyCoaches, type MyCoach } from '@/services/account'
import { closeRequest, deleteDocument, documentDay, fetchDocumentNotices, fetchMyDocuments, fetchRequestsToMe, shareDocument, type MyDocument, type RequestToMe } from '@/services/documents'
import { fetchMyAnswers } from '@/services/questionnaires'
import { byForm, type AnswerSet } from '@/utils/questionnaire'
import { useRoute } from 'vue-router'
import { backFrom } from '@/services/welcome'
import { reportError } from '@/utils/errorReporting'

const me = useAuthStore().user!.id
const back = backFrom(useRoute().query, '/athlete/hub')
const docs = ref<MyDocument[]>([])
const requests = ref<RequestToMe[]>([])
const coaches = ref<MyCoach[]>([])
const forms = ref<AnswerSet[][]>([])
const notice = ref('')
const loaded = ref(false)
const failed = ref(false)
const busy = ref(false)
const error = ref('')
const deleting = ref<MyDocument | null>(null)
/** The document picked to answer each request */
const picked = ref<Record<string, string>>({})

const load = async () => {
  ;[docs.value, requests.value, coaches.value, notice.value, forms.value] = await Promise.all([
    fetchMyDocuments(me), fetchRequestsToMe(me), fetchMyCoaches(me), fetchDocumentNotices().then(n => n.share), fetchMyAnswers(me).then(byForm)])
}
async function start() {
  failed.value = false
  try {
    await load()
    loaded.value = true
  } catch (e) {
    reportError(e, 'DocumentsView')
    failed.value = true
  }
}
onMounted(start)

const sharedWith = (d: MyDocument, coachId: string) => d.shares.some(s => s.coach_id === coachId && !s.stopped_at)
const who = (d: MyDocument) => coaches.value.filter(c => sharedWith(d, c.id)).map(c => c.display_name).join(', ')
const deleteMessage = computed(() => deleting.value?.shares.length
  ? 'It is removed for you and every coach. We ask each coach you have shared it with to delete any copies.'
  : 'It is removed for good.')

async function change(action: () => Promise<unknown>) {
  busy.value = true
  error.value = ''
  try {
    await action()
    await load()
  } catch (e) {
    reportError(e, 'DocumentsView')
    error.value = 'That did not go through. Reload the page and try again.'
  } finally {
    busy.value = false
    deleting.value = null
  }
}
</script>

<template>
  <div class="pb-20">
    <PageHeader title="My documents" show-back :back-to="back" />
    <div class="max-w-2xl mx-auto p-4 space-y-8">
      <div v-if="failed" class="card p-4 flex items-center justify-between gap-3 text-sm text-gray-700">
        This could not be loaded. <button class="btn-secondary btn-sm" @click="start">Try again</button>
      </div>
      <div v-else-if="!loaded" class="card h-48 animate-pulse bg-gray-100"></div>
      <template v-else>
        <p v-if="error" role="alert" class="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">{{ error }}</p>

        <section v-for="r in requests" :key="r.id" class="card p-4 space-y-3 bg-summit-50" :aria-label="`Request from ${r.coach.display_name}`">
          <p class="break-words"><span class="font-semibold text-gray-900">{{ r.coach.display_name }}</span> asks for: {{ r.what }}</p>
          <p class="text-sm text-gray-700 break-words"><span class="font-semibold">Why:</span> {{ r.reason }}</p>
          <div v-if="docs.length">
            <label :for="`pick-${r.id}`" class="label">Share one you have</label>
            <select :id="`pick-${r.id}`" v-model="picked[r.id]" class="input">
              <option :value="undefined">Choose a document</option>
              <option v-for="d in docs" :key="d.id" :value="d.id">{{ d.title }}, {{ documentDay(d.dated) }}</option>
            </select>
          </div>
          <template v-if="picked[r.id]">
            <p class="text-sm text-gray-700">{{ notice }}</p>
            <button class="btn-primary w-full" :disabled="busy" @click="change(() => shareDocument(picked[r.id]!, r.coach.id, true, notice, r.id))">Share with {{ r.coach.display_name }}</button>
          </template>
          <div class="flex gap-3">
            <button class="btn-secondary flex-1" :disabled="busy" @click="change(() => closeRequest(r.id))">No thanks</button>
            <router-link :to="{ path: '/documents/new', query: { for: r.id } }" class="btn-secondary flex-1 text-center">Add a new one</router-link>
          </div>
          <p class="text-sm text-gray-600">If you say no, {{ r.coach.display_name }} sees that you did.</p>
          <PauseRequests :coach-id="r.coach.id" :name="r.coach.display_name" />
        </section>

        <section>
          <p class="text-sm text-gray-700 mb-4">Reports, scans and advice you want to keep. Private unless you share them. <router-link to="/privacy/health" class="font-medium text-summit-700">How we handle health information</router-link></p>
          <router-link to="/documents/new" class="btn-primary w-full block text-center mb-4">Add a document</router-link>
          <div class="space-y-3">
            <DocumentCard v-for="d in docs" :key="d.id" :doc="d">
              <template #status>{{ who(d) ? `. Shared with ${who(d)}` : '. Only you' }}</template>
              <div class="pt-4 border-t border-gray-100 space-y-3">
                <p v-if="coaches.some(c => !sharedWith(d, c.id))" class="text-sm text-gray-600">{{ notice }}</p>
                <div v-for="c in coaches" :key="c.id" class="flex items-center justify-between gap-3">
                  <span class="text-sm" :class="sharedWith(d, c.id) ? 'font-medium text-green-800' : 'text-gray-600'">{{ sharedWith(d, c.id) ? `Shared with ${c.display_name}` : `${c.display_name} can't see this` }}</span>
                  <button class="btn-secondary btn-sm flex-shrink-0" :disabled="busy" :aria-label="`${sharedWith(d, c.id) ? 'Stop sharing' : 'Share'} ${d.title} with ${c.display_name}`"
                    @click="change(() => shareDocument(d.id, c.id, !sharedWith(d, c.id), notice))">{{ sharedWith(d, c.id) ? 'Stop sharing' : 'Share' }}</button>
                </div>
                <button class="min-h-[44px] text-sm font-medium text-red-700" @click="deleting = d">Delete this document</button>
              </div>
            </DocumentCard>
          </div>
        </section>

        <section v-if="forms.length">
          <h2 class="text-lg font-semibold text-gray-900 mb-3">Questionnaires you answered</h2>
          <ul class="card divide-y divide-gray-100">
            <li v-for="f in forms" :key="f[0]!.form_id">
              <router-link to="/questionnaires" class="p-4 block hover:bg-gray-50">
                <span class="block font-medium text-gray-900 break-words">{{ f[0]!.title }}</span>
                <span class="block text-sm text-gray-600">Last answered {{ documentDay(f[0]!.answered_on) }}</span>
              </router-link>
            </li>
          </ul>
        </section>
        <ConfirmDialog :open="!!deleting" :loading="busy" confirm-text="Delete" title="Delete this document?" :message="deleteMessage"
          @confirm="change(() => deleteDocument(deleting!))" @cancel="deleting = null" />
      </template>
    </div>
  </div>
</template>
