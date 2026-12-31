<script setup lang="ts">
/** Checklists from new coaches that aren't finished. Shows nothing when there are none. */
import { computed, onMounted, ref } from 'vue'
import { fetchWelcomes, progress, type Welcome } from '@/services/welcome'
import { reportError } from '@/utils/errorReporting'

const welcomes = ref<Welcome[]>([])
const open = computed(() => welcomes.value.map(w => ({ ...w, steps: progress(w) })).filter(w => w.steps.done < w.steps.total))
onMounted(async () => {
  try {
    welcomes.value = await fetchWelcomes()
  } catch (e) {
    reportError(e, 'WelcomeCards')
  }
})
</script>

<template>
  <ul v-if="open.length" class="space-y-3" aria-label="Getting started with your coach">
    <li v-for="w in open" :key="w.id">
      <router-link :to="`/welcome/${w.id}`" class="card p-4 flex items-center justify-between gap-3 border-summit-200 bg-summit-50">
        <span class="min-w-0">
          <span class="block font-semibold text-gray-900 break-words">Get started with {{ w.coach.display_name }}</span>
          <span class="block text-sm text-gray-700">{{ w.steps.done }} of {{ w.steps.total }} done</span>
        </span>
        <span class="text-sm font-semibold text-summit-700 flex-shrink-0">Open</span>
      </router-link>
    </li>
  </ul>
</template>
