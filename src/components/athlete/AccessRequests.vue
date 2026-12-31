<script setup lang="ts">
/** Coaches waiting for an answer. Answering happens on the sharing page, where the full wording is shown. */
import { onMounted, ref } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { fetchShares } from '@/services/sharing'
import { reportError } from '@/utils/errorReporting'

const waiting = ref(0)
onMounted(async () => {
  try {
    waiting.value = (await fetchShares({ athlete_id: useAuthStore().user!.id, status: 'requested' })).length
  } catch (e) {
    reportError(e, 'AccessRequests')
  }
})
</script>

<template>
  <router-link v-if="waiting" to="/settings/sharing" class="card p-4 flex items-center justify-between gap-3 border-summit-200 bg-summit-50 font-medium text-summit-800">
    {{ waiting === 1 ? 'A coach asks to see more of your information' : `Your coaches have ${waiting} requests to see more of your information` }}
    <span class="text-sm font-semibold flex-shrink-0">Answer</span>
  </router-link>
</template>
