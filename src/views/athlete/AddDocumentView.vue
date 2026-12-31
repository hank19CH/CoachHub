<script setup lang="ts">
/** Add a file, typed text, or both. Opened from a coach's request (?for=) it can be shared with them in the same step. */
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import PageHeader from '@/components/ui/PageHeader.vue'
import { FILE_TYPES, MAX_BYTES, fetchDocumentNotices, fetchRequestsToMe, saveDocument, withoutPhotoDetails, type RequestToMe } from '@/services/documents'
import { reportError } from '@/utils/errorReporting'
import { today } from '@/utils/dates'
import { backFrom } from '@/services/welcome'

const router = useRouter()
const route = useRoute()
const requestId = route.query.for as string | undefined
const back = backFrom(route.query, '/documents')
const me = useAuthStore().user!.id
const request = ref<RequestToMe | null>(null)
const notices = ref({ keep: '', share: '' })
const state = ref<'loading' | 'failed' | 'ready'>('loading')
const title = ref('')
const dated = ref(today())
const body = ref('')
const file = ref<File | null>(null)
const busy = ref(false)
const error = ref('')
const ready = computed(() => !!title.value.trim() && !!dated.value && (!!file.value || !!body.value.trim()))

onMounted(load)
async function load() {
  state.value = 'loading'
  try {
    const [n, asks] = await Promise.all([fetchDocumentNotices(), requestId ? fetchRequestsToMe(me) : []])
    notices.value = n
    request.value = asks.find(r => r.id === requestId) ?? null
    state.value = 'ready'
  } catch (e) {
    reportError(e, 'AddDocumentView')
    state.value = 'failed'
  }
}

function choose(e: Event) {
  const input = e.target as HTMLInputElement
  const f = input.files?.[0] ?? null
  error.value = !f ? '' : !FILE_TYPES.includes(f.type) ? 'Choose a PDF or a photo (JPEG, PNG or WebP).' : f.type === 'application/pdf' && f.size > MAX_BYTES ? 'That file is over 10 MB. Choose a smaller one.' : ''
  file.value = error.value ? null : f
  if (error.value) input.value = ''
}

async function save(share: boolean) {
  busy.value = true
  error.value = ''
  try {
    let blob: Blob | null = null
    if (file.value) {
      blob = await withoutPhotoDetails(file.value).catch(() => null)
      if (!blob) {
        error.value = 'That photo could not be read. Try another one.'
        return
      }
    }
    await saveDocument(me, { title: title.value, dated: dated.value, body: body.value, file: blob }, notices.value.keep,
      share ? { request: request.value!.id, notice: notices.value.share } : undefined)
    router.replace(back)
  } catch (e) {
    const code = (e as { message?: string }).message ?? ''
    if (/NOTICE_CHANGED|REQUEST_CLOSED/.test(code)) {
      await load()
      error.value = 'Something changed while you were writing. Check the details below and save again. Nothing was saved yet.'
    } else {
      reportError(e, 'AddDocumentView')
      error.value = 'It was not saved. Check your connection and try again.'
    }
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="pb-20">
    <PageHeader title="Add a document" show-back :back-to="back" />
    <div class="max-w-2xl mx-auto p-4">
      <div v-if="state === 'loading'" class="card h-48 animate-pulse bg-gray-100"></div>
      <div v-else-if="state === 'failed'" class="card p-4 flex items-center justify-between gap-3 text-sm text-gray-700">
        This could not be loaded. <button class="btn-secondary btn-sm" @click="load">Try again</button>
      </div>
      <form v-else class="space-y-5" @submit.prevent>
        <div v-if="request" class="card p-4 bg-summit-50 space-y-1">
          <p class="break-words"><span class="font-semibold text-gray-900">{{ request.coach.display_name }}</span> asks for: {{ request.what }}</p>
          <p class="text-sm text-gray-700 break-words"><span class="font-semibold">Why:</span> {{ request.reason }}</p>
        </div>
        <div class="card p-4 space-y-4">
          <div><label for="doc-title" class="label">Title</label><input id="doc-title" v-model="title" maxlength="120" class="input" placeholder="Knee advice from my physical therapist" /></div>
          <div><label for="doc-date" class="label">Date on it</label><input id="doc-date" v-model="dated" type="date" class="input" /></div>
          <div>
            <label for="doc-file" class="label">PDF or photo</label>
            <input id="doc-file" type="file" :accept="FILE_TYPES.join(',')" class="block w-full text-sm text-gray-700 file:mr-3 file:min-h-[44px] file:px-4 file:rounded-lg file:border-0 file:bg-summit-100 file:text-summit-800 file:font-semibold" @change="choose" />
            <p class="helper-text">Up to 10 MB. We remove the location from photos.</p>
          </div>
          <div><label for="doc-body" class="label">Or type it</label><textarea id="doc-body" v-model="body" rows="4" maxlength="20000" class="input"></textarea></div>
        </div>
        <div class="card p-4 space-y-3">
          <p class="text-sm text-gray-700">{{ notices.keep }}</p>
          <p v-if="request" class="text-sm text-gray-700">{{ notices.share }}</p>
          <router-link to="/privacy/health" class="block text-sm font-medium text-summit-700">How we handle health information</router-link>
          <p v-if="error" role="alert" class="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">{{ error }}</p>
          <p v-if="!ready" class="text-sm text-gray-600">Add a title, and a file or some text, to save.</p>
          <button v-if="request" type="button" class="btn-primary w-full" :disabled="busy || !ready" @click="save(true)">Save and share with {{ request.coach.display_name }}</button>
          <button type="button" :class="request ? 'btn-secondary' : 'btn-primary'" class="w-full" :disabled="busy || !ready" @click="save(false)">{{ busy ? 'Saving...' : 'Save, only for me' }}</button>
        </div>
      </form>
    </div>
  </div>
</template>
