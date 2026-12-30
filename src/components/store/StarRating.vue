<script setup lang="ts">
/** Shows a rating, or picks one when `editable`. */
defineProps<{ value: number; editable?: boolean }>()
const emit = defineEmits<{ (e: 'pick', stars: number): void }>()
const PATH = 'M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z'
</script>

<template>
  <div v-if="editable" role="radiogroup" aria-label="Rating" class="flex">
    <button v-for="n in 5" :key="n" type="button" role="radio" :aria-checked="value === n" :aria-label="`${n} star${n > 1 ? 's' : ''}`"
      class="w-11 h-11 flex items-center justify-center" @click="emit('pick', n)">
      <svg viewBox="0 0 24 24" :class="['w-8 h-8', n <= value ? 'text-amber-400' : 'text-gray-300']" fill="currentColor" aria-hidden="true"><path :d="PATH" /></svg>
    </button>
  </div>
  <span v-else class="inline-flex" role="img" :aria-label="`${value} out of 5 stars`">
    <svg v-for="n in 5" :key="n" viewBox="0 0 24 24" :class="['w-4 h-4', n <= Math.round(value) ? 'text-amber-400' : 'text-gray-300']" fill="currentColor" aria-hidden="true"><path :d="PATH" /></svg>
  </span>
</template>
