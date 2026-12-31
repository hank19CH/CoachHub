<script setup lang="ts">
/** The athlete's training notes: their own and every one a coach wrote about them, with who can read each. */
import { computed, onMounted, ref } from 'vue'
import { useAuthStore } from '@/stores/auth'
import PageHeader from '@/components/ui/PageHeader.vue'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import NoteCard from '@/components/notes/NoteCard.vue'
import NoteSheet from '@/components/notes/NoteSheet.vue'
import { fetchMyCoaches, type MyCoach } from '@/services/account'
import { deleteNote, fetchMyNotes, fetchNoteNotices, saveMyNote, shareNote, type MyNote } from '@/services/notes'
import { reportError } from '@/utils/errorReporting'

const me = useAuthStore().user!.id
const notes = ref<MyNote[]>([])
const coaches = ref<MyCoach[]>([])
const notices = ref({ keep: '', share: '' })
const loaded = ref(false)
const failed = ref(false)
const writing = ref(false)
const deleting = ref<MyNote | null>(null)
const busy = ref(false)
const error = ref('')

const load = async () => {
  ;[notes.value, coaches.value, notices.value] = await Promise.all([fetchMyNotes(me), fetchMyCoaches(me), fetchNoteNotices()])
}
async function start() {
  failed.value = false
  try {
    await load()
    loaded.value = true
  } catch (e) {
    reportError(e, 'NotesView')
    failed.value = true
  }
}
onMounted(start)

const by = (n: MyNote) => n.author_id === me ? 'You' : n.author?.display_name ?? 'A former coach'
const openShare = (n: MyNote, coachId: string) => n.shares.find(s => s.coach_id === coachId && !s.stopped_at)
const readers = (n: MyNote) => coaches.value.filter(c => openShare(n, c.id)).map(c => c.display_name).join(' and ')
/** Not the coach who wrote it: they keep it while they coach */
const choices = (n: MyNote) => coaches.value.filter(c => openShare(n, c.id)?.notice !== null)
const deleteMessage = computed(() => deleting.value?.shares.length
  ? 'It is removed for you and every coach. We ask each coach who could read it to delete any copies.'
  : 'It is removed for good.')

async function change(action: () => Promise<unknown>) {
  busy.value = true
  error.value = ''
  try {
    await action()
    writing.value = false
    await load()
  } catch (e) {
    if (/NOTICE_CHANGED/.test((e as { message?: string }).message ?? '')) {
      await load().catch(() => {})
      error.value = 'The wording below changed. Read it and try again.'
    } else {
      reportError(e, 'NotesView')
      error.value = 'That did not go through. Try again.'
    }
  } finally {
    busy.value = false
    deleting.value = null
  }
}
</script>

<template>
  <div class="pb-20">
    <PageHeader title="Training notes" show-back back-to="/athlete/hub" />
    <div class="max-w-2xl mx-auto p-4">
      <div v-if="failed" class="card p-4 flex items-center justify-between gap-3 text-sm text-gray-700">
        This could not be loaded. <button class="btn-secondary btn-sm" @click="start">Try again</button>
      </div>
      <div v-else-if="!loaded" class="card h-48 animate-pulse bg-gray-100"></div>
      <template v-else>
        <p class="text-sm text-gray-700 mb-4">Notes from you and your coaches. You see every note a coach writes here about you. Yours are private unless you share them. <router-link to="/privacy/health" class="font-medium text-summit-700">How we handle health information</router-link></p>
        <button class="btn-primary w-full mb-4" @click="writing = true">Write a note</button>
        <p v-if="error && !writing" role="alert" class="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2 mb-4">{{ error }}</p>
        <p v-if="!notes.length" class="text-sm text-gray-600">No notes yet.</p>
        <div class="space-y-3">
          <NoteCard v-for="n in notes" :key="n.id" :note="n" :by="by(n)">
            <details>
              <summary class="cursor-pointer min-h-[44px] flex items-center justify-between gap-2 text-sm text-gray-600">
                <span class="min-w-0 break-words">{{ readers(n) ? `${readers(n)} can read this` : 'Only you can read this' }}</span>
                <svg class="w-4 h-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7" /></svg>
              </summary>
              <div class="pt-3 border-t border-gray-100 space-y-3">
                <p v-if="choices(n).some(c => !openShare(n, c.id))" class="text-sm text-gray-600">{{ notices.share }}</p>
                <div v-for="c in choices(n)" :key="c.id" class="flex items-center justify-between gap-3">
                  <span class="text-sm" :class="openShare(n, c.id) ? 'font-medium text-green-800' : 'text-gray-600'">{{ openShare(n, c.id) ? `Shared with ${c.display_name}` : `${c.display_name} can't read this` }}</span>
                  <button class="btn-secondary btn-sm flex-shrink-0" :disabled="busy" :aria-label="`${openShare(n, c.id) ? 'Stop sharing' : 'Share'} this note with ${c.display_name}`"
                    @click="change(() => shareNote(n.id, c.id, !openShare(n, c.id), notices.share))">{{ openShare(n, c.id) ? 'Stop sharing' : 'Share' }}</button>
                </div>
                <button class="min-h-[44px] text-sm font-medium text-red-700" @click="deleting = n">Delete this note</button>
              </div>
            </details>
          </NoteCard>
        </div>
        <NoteSheet v-if="writing" title="Write a note" action="Save, only for me" :busy="busy" :error="error" @save="b => change(() => saveMyNote(me, b, notices.keep))" @close="writing = false">
          <p class="text-sm text-gray-700">{{ notices.keep }}</p>
        </NoteSheet>
        <ConfirmDialog :open="!!deleting" :loading="busy" confirm-text="Delete" title="Delete this note?" :message="deleteMessage"
          @confirm="change(() => deleteNote(deleting!.id))" @cancel="deleting = null" />
      </template>
    </div>
  </div>
</template>
