<script setup lang="ts">
/** A filled tick when a step is done, an empty ring when it isn't */
defineProps<{ done: boolean }>()
</script>

<template>
  <span class="w-6 h-6 rounded-full flex-shrink-0 flex items-center justify-center" :class="done ? 'bg-summit-800 text-white' : 'border-2 border-gray-300'">
    <svg v-if="done" class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7" /></svg>
    <span class="sr-only">{{ done ? 'Done' : 'To do' }}</span>
  </span>
</template>
