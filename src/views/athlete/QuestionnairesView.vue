<script setup lang="ts">
/** The athlete's questionnaires: what is waiting, what repeats, and every saved answer with who can see it. */
import { computed, onMounted, ref } from 'vue'
import { useAuthStore } from '@/stores/auth'
import PageHeader from '@/components/ui/PageHeader.vue'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import AnswerHistory from '@/components/questionnaires/AnswerHistory.vue'
import { fetchMyCoaches, type MyCoach } from '@/services/account'
import { deleteAnswers, endSend, fetchAnswerNotices, fetchMyAnswers, fetchSentToMe, shareAnswers, type MyAnswers, type SentToMe } from '@/services/questionnaires'
import { byForm, dueSince, repeatLabel } from '@/utils/questionnaire'
import { reportError } from '@/utils/errorReporting'
import { today } from '@/utils/dates'

const me = useAuthStore().user!.id
const sends = ref<SentToMe[]>([])
const sets = ref<MyAnswers[]>([])
const coaches = ref<MyCoach[]>([])
const notice = ref('')
const loaded = ref(false)
const failed = ref(false)
const busy = ref(false)
const error = ref('')
const deleting = ref<string | null>(null)

const due = (s: SentToMe) => !!dueSince(s, s.lastAnswer, today())
// An answered one-off has nothing left to do
const open = computed(() => sends.value.filter(s => due(s) || s.every_days || !s.lastAnswer))
const groups = computed(() => byForm(sets.value))
const sharedWith = (set: MyAnswers, coachId: string) => set.shares.some(s => s.coach_id === coachId && !s.stopped_at)

const load = async () => {
  ;[sends.value, sets.value, coaches.value, notice.value] = await Promise.all([
    fetchSentToMe(me), fetchMyAnswers(me), fetchMyCoaches(me), fetchAnswerNotices().then(n => n.share)])
}
async function start() {
  failed.value = false
  try {
    await load()
    loaded.value = true
  } catch (e) {
    reportError(e, 'QuestionnairesView')
    failed.value = true
  }
}
onMounted(start)

async function change(action: () => Promise<unknown>) {
  busy.value = true
  error.value = ''
  try {
    await action()
    await load()
  } catch (e) {
    reportError(e, 'QuestionnairesView')
    error.value = 'That did not go through. Reload the page and try again.'
  } finally {
    busy.value = false
    deleting.value = null
  }
}
</script>

<template>
  <div class="pb-20">
    <PageHeader title="Questionnaires" show-back back-to="/athlete/hub" />
    <div class="max-w-2xl mx-auto p-4 space-y-8">
      <div v-if="failed" class="card p-4 flex items-center justify-between gap-3 text-sm text-gray-700">
        This could not be loaded. <button class="btn-secondary btn-sm" @click="start">Try again</button>
      </div>
      <div v-else-if="!loaded" class="card h-48 animate-pulse bg-gray-100"></div>
      <template v-else>
        <p v-if="error" role="alert" class="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">{{ error }}</p>
        <section v-if="open.length">
          <h2 class="text-lg font-semibold text-gray-900 mb-3">From your coaches</h2>
          <ul class="card divide-y divide-gray-100">
            <li v-for="s in open" :key="s.id" class="p-4 flex items-center justify-between gap-3">
              <span class="min-w-0">
                <span class="block font-medium text-gray-900 break-words">{{ s.form.title }}</span>
                <span class="block text-sm text-gray-600">{{ s.coach.display_name }}, {{ repeatLabel(s.every_days).toLowerCase() }}{{ due(s) ? '' : s.lastAnswer ? '. Answered' : '. Not due yet' }}</span>
              </span>
              <router-link v-if="due(s)" :to="`/questionnaires/${s.id}`" class="btn-primary btn-sm flex-shrink-0">Answer</router-link>
              <button v-else class="btn-secondary btn-sm flex-shrink-0" :disabled="busy" :aria-label="`Stop asking me ${s.form.title}`" @click="change(() => endSend(s.id))">Stop</button>
            </li>
          </ul>
        </section>

        <section>
          <h2 class="text-lg font-semibold text-gray-900 mb-1">Your answers</h2>
          <p v-if="!groups.length" class="text-sm text-gray-600">{{ open.length ? 'Answers you save build up here.' : 'When a coach sends you a questionnaire, you answer it here and your answers build up over time.' }}</p>
          <template v-else>
            <p class="text-sm text-gray-600 mb-3">Private unless you share them. <router-link to="/privacy/health" class="font-medium text-summit-700">How we handle health information</router-link></p>
            <div class="space-y-4">
              <AnswerHistory v-for="g in groups" :key="g[0]!.form_id" v-slot="{ set }" :history="g">
                <div class="mt-4 pt-4 border-t border-gray-100 space-y-3">
                  <p v-if="!coaches.length" class="text-sm text-gray-600">Only you see this.</p>
                  <template v-else>
                    <p v-if="coaches.some(c => !sharedWith(set, c.id))" class="text-sm text-gray-600">{{ notice }}</p>
                    <div v-for="c in coaches" :key="c.id" class="flex items-center justify-between gap-3">
                      <span class="text-sm" :class="sharedWith(set, c.id) ? 'font-medium text-green-800' : 'text-gray-600'">{{ sharedWith(set, c.id) ? `Shared with ${c.display_name}` : `${c.display_name} can't see this` }}</span>
                      <button class="btn-secondary btn-sm flex-shrink-0" :disabled="busy" :aria-label="`${sharedWith(set, c.id) ? 'Stop sharing' : 'Share'} with ${c.display_name}`"
                        @click="change(() => shareAnswers(set.id, c.id, !sharedWith(set, c.id), notice))">{{ sharedWith(set, c.id) ? 'Stop sharing' : 'Share' }}</button>
                    </div>
                  </template>
                  <button class="min-h-[44px] text-sm font-medium text-red-700" @click="deleting = set.id">Delete these answers</button>
                </div>
              </AnswerHistory>
            </div>
          </template>
        </section>
        <ConfirmDialog :open="!!deleting" :loading="busy" confirm-text="Delete" title="Delete these answers?"
          message="They are removed for you and for any coach you share them with. If a coach could see them, we ask them to delete any copies." @confirm="change(() => deleteAnswers(deleting!))" @cancel="deleting = null" />
      </template>
    </div>
  </div>
</template>
