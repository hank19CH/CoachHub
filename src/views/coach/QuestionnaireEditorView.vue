<script setup lang="ts">
/** Build a questionnaire, see it as the athlete will, send it, and follow who has it. */
import { computed, onMounted, ref, watch } from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import PageHeader from '@/components/ui/PageHeader.vue'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import QuestionEditor from '@/components/questionnaires/QuestionEditor.vue'
import QuestionFields from '@/components/questionnaires/QuestionFields.vue'
import SendQuestionnaire from '@/components/questionnaires/SendQuestionnaire.vue'
import { TEMPLATES } from '@/config/questionnaireTemplates'
import { deleteForm, endSend, fetchForm, fetchLastShared, fetchSends, saveForm, type Send } from '@/services/questionnaires'
import { formProblem, newQuestion, repeatLabel, type Answers, type Question } from '@/utils/questionnaire'
import { reportError } from '@/utils/errorReporting'
import { parseIsoDate } from '@/utils/dates'

const route = useRoute()
const router = useRouter()
const me = useAuthStore().user!.id
const id = route.params.id as string | undefined
const title = ref('')
const reason = ref('')
const questions = ref<Question[]>([newQuestion()])
const sends = ref<Awaited<ReturnType<typeof fetchSends>>>([])
const lastShared = ref(new Map<string, string>())
const state = ref<'loading' | 'failed' | 'gone' | 'ready'>('loading')
const preview = ref(false)
const tryOut = ref<Answers>({})
const busy = ref(false)
const problem = ref('')
const done = ref('')
const sending = ref(false)
const asking = ref<'delete' | 'leave' | null>(null)

const now = () => JSON.stringify([title.value, reason.value, questions.value])
const saved = ref('')
const changed = computed(() => saved.value !== now())
watch(now, () => { problem.value = '' }) // what was wrong may be fixed now
const active = computed(() => sends.value.filter(s => !s.ended_at))

onMounted(load)
async function load() {
  state.value = 'loading'
  try {
    if (id) {
      const form = await fetchForm(id)
      if (!form) { state.value = 'gone'; return }
      ;({ title: title.value, reason: reason.value, questions: questions.value } = form)
      await loadSends()
      const { next, ...rest } = history.state ?? {}
      if (next) {
        history.replaceState(rest, '') // once only, not again on reload
        if (next === 'send') sending.value = true
        else done.value = 'Saved.'
      }
    } else {
      const t = TEMPLATES.find(x => x.key === route.query.from)
      if (t) [title.value, reason.value, questions.value] = [t.title, t.reason, JSON.parse(JSON.stringify(t.questions))]
    }
    saved.value = now()
    state.value = 'ready'
  } catch (e) {
    reportError(e, 'QuestionnaireEditorView')
    state.value = 'failed'
  }
}
async function loadSends() {
  ;[sends.value, lastShared.value] = await Promise.all([fetchSends(id!), fetchLastShared(id!)])
}

function move(i: number, by: -1 | 1) {
  const list = [...questions.value]
  ;[list[i], list[i + by]] = [list[i + by]!, list[i]!]
  questions.value = list
}
/** Follow-ups keep pointing at a question whose type changed */
const repoint = (from: string, to: string) => {
  questions.value = questions.value.map(q => (q.show_if?.id === from ? { ...q, show_if: { ...q.show_if, id: to } } : q))
}

async function run(action: () => Promise<void>, failed: string) {
  busy.value = true
  problem.value = done.value = ''
  try {
    await action()
  } catch (e) {
    reportError(e, 'QuestionnaireEditorView')
    problem.value = failed
  } finally {
    busy.value = false
  }
}
async function save(thenSend = false) {
  problem.value = formProblem(title.value, reason.value, questions.value)
  if (problem.value) return
  await run(async () => {
    if (!id || changed.value) {
      const form = await saveForm(me, { id, title: title.value, reason: reason.value, questions: questions.value })
      ;({ title: title.value, reason: reason.value, questions: questions.value } = form)
      saved.value = now()
      done.value = 'Saved.'
      if (!id) {
        // The app shows each address as a new page, so the next step travels with it
        await router.replace({ path: `/coach/questionnaires/${form.id}`, state: { next: thenSend ? 'send' : 'saved' } })
        return
      }
    }
    if (thenSend) { done.value = ''; sending.value = true }
  }, 'It was not saved. Try again.')
}
async function onSent(message: string) {
  sending.value = false
  await run(async () => { await loadSends(); done.value = message }, 'It was sent, but the list below could not be refreshed.')
}
const stop = (s: Send) => run(async () => { await endSend(s.id); await loadSends() }, 'That did not go through. Try again.')
const remove = () => run(async () => {
  await deleteForm(id!)
  saved.value = now()
  await router.replace('/coach/questionnaires')
}, 'It was not deleted. Try again.').finally(() => { asking.value = null })

const day = (d: string) => parseIsoDate(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
function sendState(s: Send): string {
  const last = lastShared.value.get(s.athlete_id)
  const shared = last ? `Last shared ${day(last)}` : 'Nothing shared yet'
  if (s.ended_at) return s.ended_by === 'athlete' ? 'Said no, or stopped it' : 'Stopped'
  return `${repeatLabel(s.every_days)} from ${day(s.start_date)}. ${shared}`
}

let leaveTo = ''
onBeforeRouteLeave(to => {
  if (state.value !== 'ready' || !changed.value || asking.value === 'leave') return true
  leaveTo = to.fullPath
  asking.value = 'leave'
  return false
})
</script>

<template>
  <div class="pb-28">
    <PageHeader :title="id ? title || 'Questionnaire' : 'New questionnaire'" show-back back-to="/coach/questionnaires" />
    <div class="max-w-2xl mx-auto p-4 space-y-5">
      <div v-if="state === 'loading'" class="card h-48 animate-pulse bg-gray-100"></div>
      <div v-else-if="state === 'failed'" class="card p-4 flex items-center justify-between gap-3 text-sm text-gray-700">
        This could not be loaded. <button class="btn-secondary btn-sm" @click="load">Try again</button>
      </div>
      <p v-else-if="state === 'gone'" class="card p-4 text-sm text-gray-700">This questionnaire is gone.</p>
      <template v-else>
        <div class="grid grid-cols-2 gap-1 p-1 bg-gray-100 rounded-xl" role="group" aria-label="View">
          <button v-for="v in [false, true]" :key="String(v)" type="button" class="min-h-[44px] rounded-lg text-sm font-semibold" :aria-pressed="preview === v"
            :class="preview === v ? 'bg-white text-summit-800 shadow-sm' : 'text-gray-600'" @click="preview = v; tryOut = {}">{{ v ? 'Preview' : 'Edit' }}</button>
        </div>

        <div v-if="preview" class="card p-4 space-y-5">
          <p class="text-gray-700 whitespace-pre-line break-words"><span class="font-semibold text-gray-900">Why:</span> {{ reason }}</p>
          <QuestionFields v-model="tryOut" :questions="questions" />
        </div>
        <form v-else class="space-y-4" @submit.prevent="save()">
          <div class="card p-4 space-y-4">
            <div><label for="form-title" class="label">Title</label><input id="form-title" v-model="title" maxlength="120" class="input" /></div>
            <div>
              <label for="form-reason" class="label">Why you ask</label>
              <textarea id="form-reason" v-model="reason" rows="2" maxlength="500" class="input"></textarea>
              <p class="helper-text">Athletes see this before the first question. Ask only what you need to plan their training.</p>
            </div>
          </div>
          <QuestionEditor v-for="(q, i) in questions" :key="i" v-model="questions[i]!" :index="i" :before="questions.slice(0, i)" :last="i === questions.length - 1"
            @move="move(i, $event)" @remove="questions = questions.filter(x => x.id !== q.id)" @retype="repoint" />
          <button type="button" class="btn-secondary w-full" @click="questions = [...questions, newQuestion()]">Add a question</button>
        </form>

        <div class="space-y-3">
          <p v-if="problem" role="alert" class="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">{{ problem }}</p>
          <p v-if="done" role="status" class="text-sm text-green-800 bg-green-50 rounded-lg px-3 py-2">{{ done }}</p>
          <p v-if="active.length && changed" class="text-sm text-gray-600">Changes reach the {{ active.length === 1 ? 'athlete who has' : `${active.length} athletes who have` }} it. Answers already saved keep the old questions.</p>
          <div class="flex gap-3">
            <button type="button" class="btn-secondary flex-1" :disabled="busy || (!!id && !changed)" @click="save()">{{ id && !changed ? 'Saved' : 'Save' }}</button>
            <button type="button" class="btn-primary flex-1" :disabled="busy" @click="save(true)">{{ changed || !id ? 'Save and send' : 'Send' }}</button>
          </div>
        </div>

        <section v-if="sends.length">
          <h2 class="text-lg font-semibold text-gray-900 mb-1">Sent</h2>
          <p class="text-sm text-gray-600 mb-3">You see answers only when an athlete shares them. Open the athlete to read them.</p>
          <ul class="card divide-y divide-gray-100">
            <li v-for="s in sends" :key="s.id" class="p-3 flex items-center justify-between gap-3">
              <router-link :to="`/coach/athletes/${s.athlete_id}`" class="min-w-0">
                <span class="block font-medium text-gray-900">{{ s.athlete?.display_name ?? 'Athlete' }}</span>
                <span class="block text-sm text-gray-600">{{ sendState(s) }}</span>
              </router-link>
              <button v-if="!s.ended_at" class="btn-secondary btn-sm flex-shrink-0" :disabled="busy" :aria-label="`Stop asking ${s.athlete?.display_name}`" @click="stop(s)">Stop</button>
            </li>
          </ul>
        </section>
        <button v-if="id" class="min-h-[44px] text-sm font-medium text-red-700" @click="asking = 'delete'">Delete this questionnaire</button>
      </template>
    </div>
    <SendQuestionnaire v-if="sending && id" :form-id="id" :title="title" :has="active.map(s => s.athlete_id)" @close="sending = false" @sent="onSent" />
    <ConfirmDialog :open="!!asking" :loading="busy" :title="asking === 'leave' ? 'Leave without saving?' : 'Delete this questionnaire?'"
      :message="asking === 'leave' ? 'Your changes will be lost.' : 'Athletes are no longer asked it. Answers they saved stay with them, and with you where they shared them.'"
      :confirm-text="asking === 'leave' ? 'Leave' : 'Delete'" @confirm="asking === 'leave' ? router.push(leaveTo) : remove()" @cancel="asking = null" />
  </div>
</template>
