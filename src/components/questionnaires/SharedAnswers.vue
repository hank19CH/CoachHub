<script setup lang="ts">
/** The questionnaire answers this athlete shares with the coach looking at them. */
import { computed, onMounted, ref } from 'vue'
import AnswerHistory from '@/components/questionnaires/AnswerHistory.vue'
import { fetchSharedAnswers } from '@/services/questionnaires'
import { byForm, type AnswerSet } from '@/utils/questionnaire'
import { reportError } from '@/utils/errorReporting'

const props = defineProps<{ athleteId: string }>()
const sets = ref<AnswerSet[]>([])
const groups = computed(() => byForm(sets.value))
onMounted(async () => {
  try {
    sets.value = await fetchSharedAnswers(props.athleteId)
  } catch (e) {
    reportError(e, 'SharedAnswers')
  }
})
</script>

<template>
  <section v-if="groups.length">
    <h2 class="text-lg font-semibold text-gray-900 mb-3">Questionnaires</h2>
    <div class="space-y-4"><AnswerHistory v-for="g in groups" :key="g[0]!.form_id" :history="g" /></div>
  </section>
</template>
