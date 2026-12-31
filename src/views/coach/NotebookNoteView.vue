<script setup lang="ts">
/** Write or change one notebook note. */
import { computed, onMounted, ref } from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import PageHeader from '@/components/ui/PageHeader.vue'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import { deleteNotebookNote, fetchNotebookNote, saveNotebookNote, type NotebookNote } from '@/services/notebook'
import { reportError } from '@/utils/errorReporting'

const router = useRouter()
const id = useRoute().params.id as string | undefined
const opened = ref<NotebookNote>()
const title = ref('')
const body = ref('')
const state = ref<'loading' | 'failed' | 'gone' | 'ready'>('loading')
const busy = ref(false)
const error = ref('')
const asking = ref<'delete' | 'leave' | null>(null)
let leaveTo = ''
let done = false
const changed = computed(() => title.value !== (opened.value?.title ?? '') || body.value !== (opened.value?.body ?? ''))

onMounted(load)
async function load() {
  state.value = 'loading'
  try {
    if (id) {
      const note = await fetchNotebookNote(id)
      if (!note) { state.value = 'gone'; return }
      opened.value = note
      title.value = note.title
      body.value = note.body
    }
    state.value = 'ready'
  } catch (e) {
    reportError(e, 'NotebookNoteView')
    state.value = 'failed'
  }
}

async function finish(action: () => Promise<boolean | void>, otherwise: string) {
  busy.value = true
  error.value = ''
  try {
    if ((await action()) === false) {
      error.value = 'This note was changed or deleted somewhere else, so nothing was saved. Copy your text, then open the note again.'
      return
    }
    done = true
    router.push('/coach/notebook')
  } catch (e) {
    reportError(e, 'NotebookNoteView')
    error.value = otherwise
  } finally {
    busy.value = false
    asking.value = null
  }
}
onBeforeRouteLeave(to => {
  if (done || state.value !== 'ready' || !changed.value || asking.value === 'leave') return true
  leaveTo = to.fullPath
  asking.value = 'leave'
  return false
})
</script>

<template>
  <div class="pb-20">
    <PageHeader :title="id ? 'Note' : 'New note'" show-back back-to="/coach/notebook" />
    <div class="max-w-2xl mx-auto p-4">
      <div v-if="state === 'loading'" class="card h-48 animate-pulse bg-gray-100"></div>
      <div v-else-if="state === 'failed'" class="card p-4 flex items-center justify-between gap-3 text-sm text-gray-700">
        This could not be loaded. <button class="btn-secondary btn-sm" @click="load">Try again</button>
      </div>
      <p v-else-if="state === 'gone'" class="card p-4 text-sm text-gray-700">This note is no longer in your notebook.</p>
      <form v-else class="space-y-4" @submit.prevent="finish(() => saveNotebookNote({ title, body }, opened), 'It was not saved. Try again.')">
        <div><label for="book-title" class="label">Title</label><input id="book-title" v-model="title" maxlength="120" class="input" /></div>
        <div>
          <label for="book-body" class="label">Note</label>
          <textarea id="book-body" v-model="body" rows="14" maxlength="50000" class="input"></textarea>
          <p class="helper-text">Only you can open this. Write anything about an athlete in their training notes instead.</p>
        </div>
        <p v-if="error" role="alert" class="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">{{ error }}</p>
        <button type="submit" class="btn-primary w-full" :disabled="busy || !title.trim() || !changed">{{ busy ? 'Saving...' : 'Save' }}</button>
        <button v-if="id" type="button" class="min-h-[44px] text-sm font-medium text-red-700" @click="asking = 'delete'">Delete this note</button>
      </form>
    </div>
    <ConfirmDialog :open="!!asking" :loading="busy" :title="asking === 'leave' ? 'Leave without saving?' : 'Delete this note?'"
      :message="asking === 'leave' ? 'Your changes will be lost.' : 'It is removed for good.'" :confirm-text="asking === 'leave' ? 'Leave' : 'Delete'"
      @confirm="asking === 'leave' ? router.push(leaveTo) : finish(() => deleteNotebookNote(id!), 'It was not deleted. Try again.')" @cancel="asking = null" />
  </div>
</template>
