<script setup lang="ts">
/** One training note. The slot holds what its reader can do with it. */
import { shareDay } from '@/services/sharing'
import type { TrainingNote } from '@/services/notes'

defineProps<{ note: TrainingNote; by: string }>()
</script>

<template>
  <article class="card p-4 space-y-2">
    <p class="text-sm text-gray-600 break-words"><span class="font-semibold text-gray-900">{{ by }}</span>, {{ shareDay(note.created_at) }}</p>
    <p class="text-gray-800 whitespace-pre-line break-words">{{ note.body }}</p>
    <slot />
  </article>
</template>
