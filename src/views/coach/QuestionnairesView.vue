<script setup lang="ts">
/** The coach's questionnaires, and templates to start from. */
import { onMounted, ref } from 'vue'
import { useAuthStore } from '@/stores/auth'
import PageHeader from '@/components/ui/PageHeader.vue'
import { TEMPLATES } from '@/config/questionnaireTemplates'
import { fetchForms, type Questionnaire } from '@/services/questionnaires'
import { reportError } from '@/utils/errorReporting'

const forms = ref<Questionnaire[]>([])
const loaded = ref(false)
const failed = ref(false)
const count = (n: number) => `${n} ${n === 1 ? 'question' : 'questions'}`
onMounted(load)
async function load() {
  failed.value = false
  try {
    forms.value = await fetchForms(useAuthStore().user!.id)
    loaded.value = true
  } catch (e) {
    reportError(e, 'QuestionnairesView')
    failed.value = true
  }
}
</script>

<template>
  <div class="pb-20">
    <PageHeader title="Questionnaires" show-back back-to="/coach/hub" />
    <div class="max-w-2xl mx-auto p-4 space-y-8">
      <p class="text-sm text-gray-700">Ask your athletes about readiness, injuries or how the week went. They choose whether to answer and whether you see it.</p>
      <div v-if="failed" class="card p-4 flex items-center justify-between gap-3 text-sm text-gray-700">
        This could not be loaded. <button class="btn-secondary btn-sm" @click="load">Try again</button>
      </div>
      <div v-else-if="!loaded" class="card h-32 animate-pulse bg-gray-100"></div>
      <section v-else-if="forms.length">
        <h2 class="text-lg font-semibold text-gray-900 mb-3">Yours</h2>
        <ul class="card divide-y divide-gray-100">
          <li v-for="f in forms" :key="f.id">
            <router-link :to="`/coach/questionnaires/${f.id}`" class="p-4 block hover:bg-gray-50">
              <span class="block font-medium text-gray-900 break-words">{{ f.title }}</span>
              <span class="block text-sm text-gray-600">{{ count(f.questions.length) }}</span>
            </router-link>
          </li>
        </ul>
      </section>
      <section>
        <h2 class="text-lg font-semibold text-gray-900 mb-3">Start a new one</h2>
        <ul class="card divide-y divide-gray-100">
          <li v-for="t in TEMPLATES" :key="t.key">
            <router-link :to="{ path: '/coach/questionnaires/new', query: { from: t.key } }" class="p-4 block hover:bg-gray-50">
              <span class="block font-medium text-gray-900">{{ t.title }}</span>
              <span class="block text-sm text-gray-600">{{ t.about }}. {{ count(t.questions.length) }}.</span>
            </router-link>
          </li>
          <li><router-link to="/coach/questionnaires/new" class="p-4 block font-medium text-summit-700 hover:bg-gray-50">Start from blank</router-link></li>
        </ul>
      </section>
    </div>
  </div>
</template>
