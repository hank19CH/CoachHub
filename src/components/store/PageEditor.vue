<script setup lang="ts">
/** The words and video at the top of the coach's public page. */
import { ref } from 'vue'
import BottomSheet from '@/components/ui/BottomSheet.vue'
import { saveCoachPage, storeError, type CoachPage } from '@/services/store'
import { normalizeVideoUrl } from '@/utils/video'

const props = defineProps<{ coachId: string; page: CoachPage }>()
const emit = defineEmits<{ (e: 'close'): void; (e: 'saved', page: CoachPage): void }>()
const form = ref<CoachPage>({ ...props.page })
const saving = ref(false)
const error = ref('')

async function save() {
  error.value = ''
  const video = form.value.store_video_url?.trim()
  if (video && !normalizeVideoUrl(video)) { error.value = 'That video link isn’t a web address.'; return }
  saving.value = true
  try {
    const page = { ...form.value, store_video_url: video ? normalizeVideoUrl(video) : null }
    await saveCoachPage(props.coachId, page)
    emit('saved', page)
  } catch (e) {
    error.value = storeError(e, 'It wasn’t saved. Try again.')
    saving.value = false
  }
}
</script>

<template>
  <BottomSheet title="Your page" @close="emit('close')">
    <form class="flex flex-col gap-4" @submit.prevent="save">
      <div>
        <label class="label" for="page-headline">Headline</label>
        <input id="page-headline" v-model="form.store_headline" type="text" maxlength="140" class="input" placeholder="Who you help, and what with" />
      </div>
      <div>
        <label class="label" for="page-about">About you</label>
        <textarea id="page-about" v-model="form.store_about" rows="6" maxlength="4000" class="input" placeholder="How you coach, who you’ve worked with, what people can expect"></textarea>
      </div>
      <div>
        <label class="label" for="page-video">Video link (optional)</label>
        <input id="page-video" v-model="form.store_video_url" type="text" inputmode="url" maxlength="500" class="input" placeholder="YouTube, Vimeo or a video file" />
      </div>
      <label class="flex items-start gap-3 min-h-[44px]">
        <input v-model="form.accepts_athletes" type="checkbox" class="mt-0.5 w-5 h-5 accent-summit-800 flex-shrink-0" />
        <span class="text-sm text-gray-800"><strong class="block">Take applications for coaching</strong> Athletes can apply from your page. Anyone you accept joins your roster without paying here.</span>
      </label>
      <p class="text-sm text-gray-600">Your photo, sports, specialties, qualifications, location and website come from <router-link to="/settings" class="font-semibold text-summit-700 underline">Settings</router-link>.</p>
      <p v-if="error" role="alert" class="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">{{ error }}</p>
      <button type="submit" class="btn-primary min-h-[48px]" :disabled="saving">{{ saving ? 'Saving…' : 'Save' }}</button>
    </form>
  </BottomSheet>
</template>
