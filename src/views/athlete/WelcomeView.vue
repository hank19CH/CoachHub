<script setup lang="ts">
/** Everything a new coach sent, as one checklist. Saying no to a question or a document settles that step too. */
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import PageHeader from '@/components/ui/PageHeader.vue'
import StepMark from '@/components/ui/StepMark.vue'
import ExerciseVideo from '@/components/athlete/ExerciseVideo.vue'
import { closeRequest } from '@/services/documents'
import { fetchWelcomes, progress, updateWelcome, type AskState, type Welcome } from '@/services/welcome'
import { normalizeVideoUrl, videoSource } from '@/utils/video'
import { reportError } from '@/utils/errorReporting'

const router = useRouter()
const id = useRoute().params.id as string
const welcome = ref<Welcome | null>(null)
const state = ref<'loading' | 'failed' | 'ready'>('loading')
const busy = ref(false)
const error = ref('')

const steps = computed(() => progress(welcome.value!))
const finished = computed(() => steps.value.done === steps.value.total)
const plays = (url: string) => ['embed', 'file'].includes(videoSource(url)?.kind ?? '')
const settled = (s: AskState, done: string) => (s === 'done' ? done : s === 'declined' ? 'You said no' : '')

onMounted(load)
async function load() {
  try {
    welcome.value = (await fetchWelcomes()).find(w => w.id === id) ?? null
    state.value = 'ready'
  } catch (e) {
    reportError(e, 'WelcomeView')
    state.value = 'failed'
  }
}

async function change(action: () => Promise<unknown>): Promise<boolean> {
  busy.value = true
  error.value = ''
  try {
    await action()
    await load()
    return true
  } catch (e) {
    reportError(e, 'WelcomeView')
    error.value = 'That was not saved. Check your connection and try again.'
    return false
  } finally {
    busy.value = false
  }
}
const now = () => new Date().toISOString()
const tick = (item: string, on: boolean) => {
  const got = welcome.value!.got.filter(g => g !== item)
  return change(() => updateWelcome(id, { got: on ? [...got, item] : got }))
}
async function chooseSharing() {
  if (welcome.value!.sharing || await change(() => updateWelcome(id, { sharing_at: now() }))) router.push({ path: '/settings/sharing', query: { welcome: id } })
}
async function putAway() {
  if (await change(() => updateWelcome(id, { closed_at: now() }))) router.push('/athlete/dashboard')
}
</script>

<template>
  <div class="pb-20">
    <PageHeader :title="welcome ? `Get started with ${welcome.coach.display_name}` : 'Get started'" show-back back-to="/athlete/hub" />
    <div class="max-w-2xl mx-auto p-4 space-y-4">
      <div v-if="state === 'loading'" class="card h-48 animate-pulse bg-gray-100"></div>
      <div v-else-if="state === 'failed'" class="card p-4 flex items-center justify-between gap-3 text-sm text-gray-700">
        This could not be loaded. <button class="btn-secondary btn-sm" @click="load">Try again</button>
      </div>
      <p v-else-if="!welcome" class="card p-4 text-sm text-gray-700">This checklist is closed. <router-link to="/athlete/dashboard" class="font-medium text-summit-700">Go to your training</router-link></p>
      <template v-else>
        <div>
          <p class="text-sm font-medium text-gray-900">{{ finished ? 'All done.' : `${steps.done} of ${steps.total} done` }}</p>
          <div role="progressbar" :aria-valuenow="steps.done" aria-valuemin="0" :aria-valuemax="steps.total" aria-label="Checklist progress" class="mt-2 h-2 rounded-full bg-summit-100 overflow-hidden">
            <div class="h-full bg-summit-800 transition-all" :style="{ width: `${(steps.done / steps.total) * 100}%` }"></div>
          </div>
        </div>
        <p v-if="error" role="alert" class="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">{{ error }}</p>

        <section class="card p-4 space-y-3">
          <h2 class="flex items-center gap-3 font-semibold text-gray-900"><StepMark :done="welcome.read" /> Welcome</h2>
          <p class="text-gray-800 whitespace-pre-line break-words">{{ welcome.message }}</p>
          <div v-for="l in welcome.links" :key="l.url + l.title" class="space-y-2">
            <template v-if="plays(l.url)">
              <p class="font-medium text-gray-900 break-words">{{ l.title }}</p>
              <ExerciseVideo :url="l.url" :exercise-name="l.title" noun="video" />
            </template>
            <a v-else :href="normalizeVideoUrl(l.url) ?? undefined" target="_blank" rel="noopener noreferrer" class="inline-flex items-center min-h-[44px] font-medium text-summit-700 underline break-words">{{ l.title }}<span class="sr-only"> (opens a new tab)</span></a>
          </div>
          <button v-if="!welcome.read" class="btn-primary w-full" :disabled="busy" @click="change(() => updateWelcome(id, { read_at: now() }))">Got it</button>
        </section>

        <section v-if="welcome.equipment.length" class="card p-4">
          <h2 class="flex items-center gap-3 font-semibold text-gray-900"><StepMark :done="welcome.equipment.every(e => welcome!.got.includes(e))" /> Equipment</h2>
          <p class="mt-2 text-sm text-gray-600">Tick what you have. Only you see your ticks, so message {{ welcome.coach.display_name }} if you can't get something.</p>
          <label v-for="e in welcome.equipment" :key="e" class="flex items-center gap-3 min-h-[44px] text-gray-800">
            <input type="checkbox" class="w-5 h-5 accent-summit-800 flex-shrink-0" :checked="welcome.got.includes(e)" :disabled="busy" @change="tick(e, ($event.target as HTMLInputElement).checked)" />
            <span class="min-w-0 break-words">{{ e }}</span>
          </label>
        </section>

        <section v-for="q in welcome.questionnaires" :key="q.id" class="card p-4 flex items-center gap-3">
          <StepMark :done="q.state !== 'open'" />
          <div class="flex-1 min-w-0">
            <h2 class="font-semibold text-gray-900 break-words">{{ q.title }}</h2>
            <p class="text-sm text-gray-600">{{ settled(q.state, 'Answered') || 'Questionnaire. You decide who sees your answers.' }}</p>
          </div>
          <router-link v-if="q.state === 'open'" :to="{ path: `/questionnaires/${q.id}`, query: { welcome: id } }" class="btn-secondary btn-sm flex-shrink-0" :aria-label="`Open ${q.title}`">Open</router-link>
        </section>

        <section v-for="d in welcome.documents" :key="d.id" class="card p-4 space-y-3">
          <div class="flex items-start gap-3">
            <StepMark :done="d.state !== 'open'" />
            <div class="min-w-0">
              <h2 class="font-semibold text-gray-900 break-words">{{ d.title }}</h2>
              <p class="text-sm text-gray-600 break-words">{{ settled(d.state, 'Shared') || `Why: ${d.reason}` }}</p>
            </div>
          </div>
          <template v-if="d.state === 'open'">
            <div class="flex gap-3">
              <button class="btn-secondary flex-1" :disabled="busy" @click="change(() => closeRequest(d.id))">No thanks</button>
              <router-link :to="{ path: '/documents/new', query: { for: d.id, welcome: id } }" class="btn-secondary flex-1 text-center">Add it</router-link>
            </div>
            <router-link :to="{ path: '/documents', query: { welcome: id } }" class="inline-flex items-center min-h-[44px] text-sm font-medium text-summit-700">Share one you already have</router-link>
          </template>
        </section>

        <section class="card p-4 space-y-3">
          <h2 class="flex items-center gap-3 font-semibold text-gray-900"><StepMark :done="welcome.sharing" /> Choose what to share</h2>
          <p class="text-sm text-gray-700">{{ welcome.coach.display_name }} sees the sessions they set and your results in them. Check-ins, personal bests, goals and training notes stay private unless you share them.</p>
          <button class="btn-secondary w-full" :disabled="busy" @click="chooseSharing">{{ welcome.sharing ? 'Change what you share' : 'Choose' }}</button>
        </section>

        <button :class="finished ? 'btn-primary' : 'btn-secondary'" class="w-full" :disabled="busy" @click="putAway">{{ finished ? 'Go to your training' : 'Close this checklist' }}</button>
        <p v-if="!finished" class="text-sm text-gray-600">Closing it doesn't answer anything. Questionnaires and document requests stay in your hub.</p>
      </template>
    </div>
  </div>
</template>
