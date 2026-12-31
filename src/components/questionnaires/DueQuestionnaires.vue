<script setup lang="ts">
/** Questionnaires waiting for the athlete today. Shows nothing when there are none. */
import { onMounted, ref } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { fetchSentToMe, type SentToMe } from '@/services/questionnaires'
import { dueSince } from '@/utils/questionnaire'
import { reportError } from '@/utils/errorReporting'
import { today } from '@/utils/dates'

const due = ref<SentToMe[]>([])
onMounted(async () => {
  try {
    due.value = (await fetchSentToMe(useAuthStore().user!.id)).filter(s => dueSince(s, s.lastAnswer, today()))
  } catch (e) {
    reportError(e, 'DueQuestionnaires')
  }
})
</script>

<template>
  <ul v-if="due.length" class="space-y-3" aria-label="Questionnaires waiting for you">
    <li v-for="s in due" :key="s.id">
      <router-link :to="`/questionnaires/${s.id}`" class="card p-4 flex items-center justify-between gap-3">
        <span class="min-w-0">
          <span class="block font-semibold text-gray-900 break-words">{{ s.form.title }}</span>
          <span class="block text-sm text-gray-600">{{ s.coach.display_name }} asks</span>
        </span>
        <span class="text-sm font-semibold text-summit-700 flex-shrink-0">Open</span>
      </router-link>
    </li>
  </ul>
</template>
