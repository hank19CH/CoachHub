<script setup lang="ts">
/** The athlete's training notes: their own and every one a coach wrote about them, and which coaches can read them. */
import { computed, onMounted, ref } from 'vue'
import { useAuthStore } from '@/stores/auth'
import PageHeader from '@/components/ui/PageHeader.vue'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import NoteCard from '@/components/notes/NoteCard.vue'
import NoteSheet from '@/components/notes/NoteSheet.vue'
import NoteSharing from '@/components/notes/NoteSharing.vue'
import { fetchMyCoaches, type MyCoach } from '@/services/account'
import { deleteNote, fetchNotes, saveMyNote, type TrainingNote } from '@/services/notes'
import { fetchNotices, fetchShares, setSharing, type Share } from '@/services/sharing'
import { reportError } from '@/utils/errorReporting'

const me = useAuthStore().user!.id
const notes = ref<TrainingNote[]>([])
const coaches = ref<MyCoach[]>([])
const shares = ref<Share[]>([])
const notices = ref({ keep_note: '', notes: '' })
const loaded = ref(false)
const failed = ref(false)
const writing = ref(false)
const deleting = ref<TrainingNote | null>(null)
const busy = ref(false)
const error = ref('')

const load = async () => {
  ;[notes.value, coaches.value, shares.value, notices.value] = await Promise.all([
    fetchNotes(me), fetchMyCoaches(me), fetchShares({ athlete_id: me, kind: 'notes' }), fetchNotices()])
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

const by = (n: TrainingNote) => n.author_id === me ? 'You' : n.author?.display_name ?? 'A former coach'
const readers = computed(() => coaches.value.filter(c => shares.value.some(s => s.coach_id === c.id && s.status === 'approved')).map(c => c.display_name).join(' and '))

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
        <p class="text-sm text-gray-700 mb-4">Notes from you and your coaches. You see every note a coach writes here about you. <router-link to="/privacy/health" class="font-medium text-summit-700">How we handle health information</router-link></p>
        <button class="btn-primary w-full mb-4" @click="writing = true">Write a note</button>
        <p v-if="error && !writing" role="alert" class="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2 mb-4">{{ error }}</p>
        <NoteSharing v-if="coaches.length" class="mb-4" :coaches="coaches" :shares="shares" :notice="notices.notes" :busy="busy"
          @answer="(coach, share) => change(() => setSharing(coach, 'notes', share, notices.notes))" />
        <p v-if="!notes.length" class="text-sm text-gray-600">No notes yet.</p>
        <div class="space-y-3">
          <NoteCard v-for="n in notes" :key="n.id" :note="n" :by="by(n)">
            <button class="min-h-[44px] text-sm font-medium text-red-700" :aria-label="`Delete this note by ${by(n)}`" @click="deleting = n">Delete</button>
          </NoteCard>
        </div>
        <NoteSheet v-if="writing" title="Write a note" :action="readers ? 'Save' : 'Save, only for me'" :busy="busy" :error="error" @save="b => change(() => saveMyNote(me, b, notices.keep_note))" @close="writing = false">
          <p v-if="readers" class="text-sm font-medium text-gray-900">{{ readers }} can read this, because you share your notes with them.</p>
          <p class="text-sm text-gray-700">{{ notices.keep_note }}</p>
        </NoteSheet>
        <ConfirmDialog :open="!!deleting" :loading="busy" confirm-text="Delete" title="Delete this note?" message="It is removed for you and every coach. We ask any coach who could read it to delete their copies."
          @confirm="change(() => deleteNote(deleting!.id))" @cancel="deleting = null" />
      </template>
    </div>
  </div>
</template>
