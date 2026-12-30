<script setup lang="ts">
/** A form or choice over the page: a sheet from the bottom on phones, a centred box on larger screens. */
import { nextTick, onMounted, onUnmounted, ref } from 'vue'

defineProps<{ title: string }>()
const emit = defineEmits<{ (e: 'close'): void }>()

const box = ref<HTMLElement | null>(null)
const before = document.activeElement as HTMLElement | null
const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') emit('close') }

onMounted(async () => {
  document.addEventListener('keydown', onKey)
  document.body.classList.add('overflow-hidden')
  await nextTick()
  box.value?.focus()
})
onUnmounted(() => {
  document.removeEventListener('keydown', onKey)
  document.body.classList.remove('overflow-hidden')
  before?.focus?.()
})
</script>

<template>
  <Teleport to="body">
    <div class="fixed inset-0 z-[60] bg-black/50 flex items-end sm:items-center justify-center sm:p-6" @click.self="emit('close')">
      <div ref="box" role="dialog" aria-modal="true" :aria-label="title" tabindex="-1"
        class="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl max-h-[92vh] overflow-y-auto p-5 focus:outline-none">
        <div class="flex items-start justify-between gap-3 mb-4">
          <h2 class="font-display text-xl font-bold text-gray-900">{{ title }}</h2>
          <button type="button" class="w-11 h-11 -mt-2 -mr-2 flex-shrink-0 rounded-full hover:bg-gray-100 flex items-center justify-center text-gray-600" aria-label="Close" @click="emit('close')">
            <svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>
        <slot />
      </div>
    </div>
  </Teleport>
</template>
