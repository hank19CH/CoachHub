<script setup lang="ts">
/** AI import: the coach settles every value the AI could not read for certain. Nothing is pre-filled. */
import { computed, ref } from 'vue'
import type { Question } from '@/services/sheetImport/transcript'

const props = defineProps<{ questions: Question[] }>()
const emit = defineEmits<{ confirm: [answers: Record<string, string>]; cancel: [] }>()

const answers = ref<Record<string, string>>({})
const leftBlank = ref<string[]>([])
const settled = (q: Question) => !!answers.value[q.id]?.trim() || leftBlank.value.includes(q.id)
const open = computed(() => props.questions.filter(q => !settled(q)).length)

function toggleBlank(id: string) {
  if (leftBlank.value.includes(id)) leftBlank.value = leftBlank.value.filter(x => x !== id)
  else {
    leftBlank.value = [...leftBlank.value, id]
    delete answers.value[id]
  }
}

const confirm = () => emit('confirm', Object.fromEntries(props.questions.map(q => [q.id, answers.value[q.id]?.trim() ?? ''])))
</script>

<template>
  <form class="space-y-6" @submit.prevent="confirm">
    <div>
      <h2 class="text-lg font-bold text-gray-900">A few things to check</h2>
      <p class="text-sm text-gray-600 mt-1">These weren't clear in your file. Type what each one should be, with its unit if it has one.</p>
    </div>

    <div class="border border-gray-200 rounded-xl divide-y divide-gray-100">
      <div v-for="q in questions" :key="q.id" class="p-3 sm:grid sm:grid-cols-2 sm:gap-4 sm:items-center space-y-2 sm:space-y-0">
        <label :for="`q-${q.id}`" class="block min-w-0">
          <span class="block text-sm font-medium text-gray-900">{{ q.label }}</span>
          <span class="block text-xs text-gray-500 break-words">{{ q.where }}</span>
          <span v-if="q.seen" class="block text-xs text-amber-800 break-words">It looks like: {{ q.seen }}</span>
        </label>
        <div class="flex gap-2">
          <input
            :id="`q-${q.id}`" v-model="answers[q.id]" type="text" :disabled="leftBlank.includes(q.id)"
            class="w-full min-w-0 text-base sm:text-sm px-3 py-2 border rounded-lg bg-white focus:outline-none focus:ring-1 focus:ring-summit-400 focus:border-summit-400 disabled:bg-gray-50"
            :class="settled(q) ? 'border-gray-200' : 'border-amber-400'"
          />
          <button
            v-if="!q.required" type="button" :aria-pressed="leftBlank.includes(q.id)"
            class="shrink-0 text-sm px-3 py-2 rounded-lg border transition-colors"
            :class="leftBlank.includes(q.id) ? 'border-summit-500 bg-summit-50 text-summit-700 font-medium' : 'border-gray-200 text-gray-600 hover:border-gray-300'"
            @click="toggleBlank(q.id)"
          >Leave blank</button>
        </div>
      </div>
    </div>

    <div class="flex gap-3">
      <button
        type="submit" :disabled="open > 0"
        class="flex-1 bg-summit-600 text-white px-6 py-3 rounded-xl font-medium hover:bg-summit-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
      >{{ open ? `${open} left to check` : 'Continue' }}</button>
      <button type="button" class="px-6 py-3 border border-gray-300 rounded-xl font-medium hover:bg-gray-50 transition-colors" @click="emit('cancel')">Cancel</button>
    </div>
  </form>
</template>
