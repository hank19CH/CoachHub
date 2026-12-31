<script setup lang="ts">
/** A coach's video or short lesson, as the athlete sees it. Ticking it off is up to the screen around it. */
import ExerciseVideo from './ExerciseVideo.vue'

defineProps<{
  lesson: { name: string; description?: string | null; video_url?: string | null }
  done?: boolean
}>()
</script>

<template>
  <div>
    <div class="flex items-center gap-2 text-sm font-semibold">
      <span class="text-summit-700">Lesson</span>
      <span v-if="done" class="px-2 py-0.5 rounded-full bg-green-100 text-green-800">Done</span>
    </div>
    <h2 class="mt-1 text-xl font-bold text-gray-900 break-words">{{ lesson.name }}</h2>
    <ExerciseVideo v-if="lesson.video_url" class="mt-3" :url="lesson.video_url" :exercise-name="lesson.name" noun="video" />
    <p v-if="lesson.description" class="mt-3 text-gray-800 leading-relaxed whitespace-pre-line break-words">{{ lesson.description }}</p>
  </div>
</template>
