<script setup lang="ts">
/** One questionnaire: who asks, why and what happens to the answers; then the questions; then share, or keep private.
 * Nothing leaves the phone until the athlete saves. */
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import PageHeader from '@/components/ui/PageHeader.vue'
import PauseRequests from '@/components/athlete/PauseRequests.vue'
import QuestionFields from '@/components/questionnaires/QuestionFields.vue'
import { endSend, fetchAnswerNotices, fetchSentToMe, saveAnswers, type SentToMe } from '@/services/questionnaires'
import { answersToSave, dueSince, repeatLabel, type Answers } from '@/utils/questionnaire'
import { reportError } from '@/utils/errorReporting'
import { today } from '@/utils/dates'
import { backFrom } from '@/services/welcome'

const router = useRouter()
const me = useAuthStore().user!.id
const route = useRoute()
const id = route.params.id as string
const back = backFrom(route.query, '/questionnaires')
const send = ref<SentToMe | null>(null)
const notices = ref({ keep: '', share: '' })
const state = ref<'loading' | 'failed' | 'gone' | 'intro' | 'questions'>('loading')
const answers = ref<Answers>({})
const busy = ref(false)
const error = ref('')
const ready = computed(() => !!send.value && Object.keys(answersToSave(send.value.form.questions, answers.value)).length > 0)

onMounted(load)
async function load() {
  state.value = 'loading'
  try {
    const [found, wording] = await Promise.all([fetchSentToMe(me, id), fetchAnswerNotices()])
    send.value = found[0] ?? null
    notices.value = wording
    state.value = send.value && dueSince(send.value, send.value.lastAnswer, today()) ? 'intro' : 'gone'
  } catch (e) {
    reportError(e, 'AnswerQuestionnaireView')
    state.value = 'failed'
  }
}

async function save(share: boolean) {
  busy.value = true
  error.value = ''
  try {
    await saveAnswers(send.value!, today(), answersToSave(send.value!.form.questions, answers.value), notices.value.keep, share ? notices.value.share : null)
    router.replace(back)
  } catch (e) {
    const code = (e as { message?: string }).message ?? ''
    if (/FORM_CHANGED|NOTICE_CHANGED/.test(code)) {
      // Show the new questions or wording; answers to questions that are still there are kept
      await load()
      error.value = 'This changed while you were answering. Check it and save again. Nothing was saved yet.'
    } else if (/NOT_OPEN|ALREADY_ANSWERED/.test(code)) state.value = 'gone'
    else {
      reportError(e, 'AnswerQuestionnaireView')
      error.value = 'Your answers were not saved. Try again.'
    }
  } finally {
    busy.value = false
  }
}

async function decline() {
  busy.value = true
  error.value = ''
  try {
    await endSend(id)
    router.replace(back)
  } catch (e) {
    reportError(e, 'AnswerQuestionnaireView')
    error.value = 'That did not go through. Try again.'
    busy.value = false
  }
}
</script>

<template>
  <div class="pb-20">
    <PageHeader :title="send?.form.title ?? 'Questionnaire'" show-back :back-to="back" />
    <div class="max-w-2xl mx-auto p-4 space-y-5">
      <div v-if="state === 'loading'" class="card h-48 animate-pulse bg-gray-100"></div>
      <div v-else-if="state === 'failed'" class="card p-4 flex items-center justify-between gap-3 text-sm text-gray-700">
        This could not be loaded. <button class="btn-secondary btn-sm" @click="load">Try again</button>
      </div>
      <p v-else-if="state === 'gone'" class="card p-4 text-sm text-gray-700">There is nothing to answer here now. <router-link to="/questionnaires" class="font-medium text-summit-700">Your questionnaires</router-link></p>
      <template v-else-if="send">
        <p v-if="error" role="alert" class="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">{{ error }}</p>
        <template v-if="state === 'intro'">
          <div class="card p-4 space-y-3 text-gray-700">
            <p><span class="font-semibold text-gray-900">{{ send.coach.display_name }}</span> asks {{ send.form.questions.length }} {{ send.form.questions.length === 1 ? 'question' : 'questions' }}<template v-if="send.every_days">, {{ repeatLabel(send.every_days).toLowerCase() }}</template>.</p>
            <p class="whitespace-pre-line break-words"><span class="font-semibold text-gray-900">Why:</span> {{ send.form.reason }}</p>
            <p>You decide at the end whether {{ send.coach.display_name }} sees your answers.</p>
            <p class="text-sm">{{ notices.keep }}</p>
            <router-link to="/privacy/health" class="block text-sm font-medium text-summit-700">How we handle health information</router-link>
          </div>
          <button class="btn-primary w-full" :disabled="busy" @click="state = 'questions'">Start</button>
          <button class="btn-secondary w-full" :disabled="busy" @click="decline">{{ send.every_days ? 'Stop asking me this' : 'No thanks' }}</button>
          <p class="text-sm text-gray-600">If you say no, {{ send.coach.display_name }} sees that you did.</p>
          <PauseRequests :coach-id="send.coach.id" :name="send.coach.display_name" />
        </template>
        <form v-else class="space-y-6" @submit.prevent>
          <QuestionFields v-model="answers" :questions="send.form.questions" class="card p-4" />
          <div class="card p-4 space-y-3">
            <h2 class="font-semibold text-gray-900">Who can see this?</h2>
            <p class="text-sm text-gray-700">{{ notices.share }}</p>
            <p v-if="!ready" class="text-sm text-gray-600">Answer at least one question to save.</p>
            <button type="button" class="btn-primary w-full" :disabled="busy || !ready" @click="save(true)">Save and share with {{ send.coach.display_name }}</button>
            <button type="button" class="btn-secondary w-full" :disabled="busy || !ready" @click="save(false)">Save, only for me</button>
          </div>
        </form>
      </template>
    </div>
  </div>
</template>
