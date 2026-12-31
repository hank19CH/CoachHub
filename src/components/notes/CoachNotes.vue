<script setup lang="ts">
/** For a coach: notes they wrote about this athlete, and notes the athlete shares with them. */
import { onMounted, ref } from 'vue'
import { useAuthStore } from '@/stores/auth'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import NoteCard from '@/components/notes/NoteCard.vue'
import NoteSheet from '@/components/notes/NoteSheet.vue'
import { canTakeBack, deleteNote, fetchNotesAbout, writeNote, type TrainingNote } from '@/services/notes'
import { reportError } from '@/utils/errorReporting'

const props = defineProps<{ athleteId: string; name: string }>()
const me = useAuthStore().user!.id
const notes = ref<TrainingNote[]>([])
const loaded = ref(false)
const writing = ref(false)
const takingBack = ref<TrainingNote | null>(null)
const busy = ref(false)
const error = ref('')

const load = async () => { notes.value = await fetchNotesAbout(props.athleteId) }
onMounted(async () => {
  try {
    await load()
    loaded.value = true
  } catch (e) {
    reportError(e, 'CoachNotes')
  }
})
const by = (n: TrainingNote) =>
  n.author_id === me ? 'You' : n.author_id === props.athleteId ? props.name : n.author?.display_name ?? 'Another coach'

async function run(action: () => Promise<unknown>) {
  busy.value = true
  error.value = ''
  try {
    await action()
    writing.value = false
    await load()
  } catch (e) {
    reportError(e, 'CoachNotes')
    error.value = 'That did not go through. Try again.'
  } finally {
    busy.value = false
    takingBack.value = null
  }
}
</script>

<template>
  <section v-if="loaded">
    <div class="flex items-center justify-between gap-3 mb-3">
      <h2 class="text-lg font-semibold text-gray-900">Training notes</h2>
      <button class="btn-secondary btn-sm" @click="writing = true">Write a note</button>
    </div>
    <div v-if="notes.length" class="space-y-3">
      <NoteCard v-for="n in notes" :key="n.id" :note="n" :by="by(n)">
        <button v-if="canTakeBack(n, me)" class="min-h-[44px] text-sm font-medium text-red-700" @click="takingBack = n">Take back</button>
      </NoteCard>
    </div>
    <p v-else class="text-sm text-gray-600">No notes yet. {{ name }} sees any note you write, and can share their own with you.</p>
    <p v-if="error && !writing" role="alert" class="mt-2 text-sm text-red-700">{{ error }}</p>

    <NoteSheet v-if="writing" title="Write a training note" :action="`Send to ${name}`" :busy="busy" :error="error" @save="b => run(() => writeNote(athleteId, b))" @close="writing = false">
      <p class="text-sm text-gray-700">{{ name }} sees this straight away and can share it with their other coaches. Keep it to training, and leave out injuries and health details. You can take it back for 24 hours.</p>
    </NoteSheet>
    <ConfirmDialog :open="!!takingBack" :loading="busy" title="Take back this note?" confirm-text="Take back"
      :message="`It is removed for everyone, and ${name} is told you took it back.`" @confirm="run(() => deleteNote(takingBack!.id))" @cancel="takingBack = null" />
  </section>
</template>
