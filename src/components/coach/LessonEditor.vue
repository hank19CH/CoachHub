<script setup lang="ts">
/** Add or edit a video or short lesson in a session. The session's screen does the saving. */
import { ref } from 'vue'
import { normalizeVideoUrl } from '@/utils/video'

export interface LessonInput {
  name: string
  video_url: string | null
  description: string | null
  /** Only asked for a new lesson */
  place: 'start' | 'end'
}

const props = defineProps<{
  lesson: { name: string; description?: string | null; video_url?: string | null } | null
  saving: boolean
  error: string
}>()
const emit = defineEmits<{ save: [lesson: LessonInput]; cancel: [] }>()

const name = ref(props.lesson?.name ?? '')
const video = ref(props.lesson?.video_url ?? '')
const text = ref(props.lesson?.description ?? '')
const place = ref<'start' | 'end'>('start')
const problem = ref('')

function save() {
  const url = normalizeVideoUrl(video.value)
  if (!name.value.trim()) problem.value = 'Give it a title.'
  else if (video.value.trim() && !url) problem.value = "That video link can't be read. Paste the full address, starting with https://."
  else if (!url && !text.value.trim()) problem.value = 'Add a video link, some text, or both.'
  else {
    problem.value = ''
    emit('save', { name: name.value.trim(), video_url: url, description: text.value.trim() || null, place: place.value })
  }
}
</script>

<template>
  <div class="fixed inset-0 bg-black/50 z-50 flex items-end sm:items-center justify-center sm:p-4" @keydown.esc="!saving && emit('cancel')">
    <form
      role="dialog"
      aria-modal="true"
      aria-labelledby="lesson-title"
      class="bg-white w-full max-w-lg rounded-t-2xl sm:rounded-2xl p-5 max-h-[90vh] overflow-y-auto space-y-4"
      novalidate
      @submit.prevent="save"
    >
      <div>
        <h2 id="lesson-title" class="text-lg font-bold text-gray-900">{{ lesson ? 'Edit video or lesson' : 'Add a video or lesson' }}</h2>
        <p class="mt-1 text-sm text-gray-600">Your athlete opens it in the session and ticks it off. Use it for a welcome, technique, or why this week matters.</p>
      </div>

      <div>
        <label for="lesson-name" class="label">Title</label>
        <input id="lesson-name" v-model="name" type="text" maxlength="120" class="input" placeholder="Welcome to the program" />
      </div>
      <div>
        <label for="lesson-video" class="label">Video link</label>
        <input id="lesson-video" v-model="video" type="url" class="input" placeholder="https://youtube.com/watch?v=..." />
        <p class="helper-text">YouTube, Vimeo and video files play in the app. Other links open in a new tab.</p>
      </div>
      <div>
        <label for="lesson-text" class="label">Text</label>
        <textarea id="lesson-text" v-model="text" rows="6" maxlength="5000" class="input" placeholder="What you want them to know"></textarea>
      </div>
      <fieldset v-if="!lesson">
        <legend class="label">Where in the session</legend>
        <div class="flex gap-5">
          <label class="flex items-center gap-2 min-h-[44px] text-sm text-gray-800"><input v-model="place" type="radio" value="start" /> At the start</label>
          <label class="flex items-center gap-2 min-h-[44px] text-sm text-gray-800"><input v-model="place" type="radio" value="end" /> At the end</label>
        </div>
      </fieldset>

      <p v-if="problem || error" role="alert" class="p-3 bg-red-50 rounded-xl text-red-700 text-sm">{{ problem || error }}</p>
      <div class="flex gap-3">
        <button type="button" class="btn-secondary flex-1" :disabled="saving" @click="emit('cancel')">Cancel</button>
        <button type="submit" class="btn-primary flex-1" :disabled="saving">{{ saving ? 'Saving...' : lesson ? 'Save' : 'Add to session' }}</button>
      </div>
    </form>
  </div>
</template>
