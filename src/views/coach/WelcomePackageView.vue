<script setup lang="ts">
/** The coach writes this once. Each new athlete gets it as one checklist. */
import { onMounted, ref } from 'vue'
import { useAuthStore } from '@/stores/auth'
import PageHeader from '@/components/ui/PageHeader.vue'
import { fetchForms, type Questionnaire } from '@/services/questionnaires'
import { fetchPackage, savePackage, tidyPackage, type WelcomePackage } from '@/services/welcome'
import { reportError } from '@/utils/errorReporting'

const me = useAuthStore().user!.id
const pack = ref<WelcomePackage>({ auto_send: true, message: '', links: [], equipment: [], questionnaire_ids: [], documents: [] })
const equipment = ref('') // one per line
const forms = ref<Questionnaire[]>([])
const state = ref<'loading' | 'failed' | 'ready'>('loading')
const busy = ref(false)
const saved = ref(false)
const error = ref('')

onMounted(load)
async function load() {
  state.value = 'loading'
  try {
    const [found, mine] = await Promise.all([fetchPackage(me), fetchForms(me)])
    forms.value = mine
    if (found) {
      pack.value = { ...found, questionnaire_ids: found.questionnaire_ids.filter(id => mine.some(f => f.id === id)) }
      equipment.value = found.equipment.join('\n')
    }
    state.value = 'ready'
  } catch (e) {
    reportError(e, 'WelcomePackageView')
    state.value = 'failed'
  }
}

async function save() {
  saved.value = false
  const { value, problem } = tidyPackage({ ...pack.value, equipment: equipment.value.split('\n') })
  error.value = problem
  if (problem) return
  busy.value = true
  try {
    await savePackage(me, value)
    pack.value = value
    equipment.value = value.equipment.join('\n')
    saved.value = true
  } catch (e) {
    reportError(e, 'WelcomePackageView')
    error.value = 'It was not saved. Check your connection and try again.'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="pb-20">
    <PageHeader title="Welcome package" show-back back-to="/coach/hub" />
    <div class="max-w-2xl mx-auto p-4">
      <div v-if="state === 'loading'" class="card h-48 animate-pulse bg-gray-100"></div>
      <div v-else-if="state === 'failed'" class="card p-4 flex items-center justify-between gap-3 text-sm text-gray-700">
        This could not be loaded. <button class="btn-secondary btn-sm" @click="load">Try again</button>
      </div>
      <form v-else class="space-y-5" novalidate @submit.prevent="save" @input="saved = false">
        <p class="text-sm text-gray-700">New athletes get this as one checklist when they join you. Leave out any part you don't need. They can say no to any question or document.</p>

        <div class="card p-4">
          <label for="pack-message" class="label">Welcome message</label>
          <textarea id="pack-message" v-model="pack.message" rows="6" maxlength="4000" class="input" placeholder="What happens first, when their training arrives, and how to reach you"></textarea>
        </div>

        <fieldset class="card p-4 space-y-4">
          <legend class="sr-only">Videos and links</legend>
          <div><h2 class="font-semibold text-gray-900" aria-hidden="true">Videos and links</h2><p class="text-sm text-gray-600">A welcome video, or a guide you keep online. Make sure anyone with the link can open it.</p></div>
          <div v-for="(l, i) in pack.links" :key="i" class="space-y-2">
            <input v-model="l.title" maxlength="120" class="input" placeholder="Name" :aria-label="`Name of link ${i + 1}`" />
            <input v-model="l.url" type="url" inputmode="url" maxlength="500" class="input" placeholder="https://" :aria-label="`Web address of link ${i + 1}`" />
            <button type="button" class="min-h-[44px] text-sm font-medium text-red-700" :aria-label="`Remove link ${i + 1}`" @click="pack.links.splice(i, 1); saved = false">Remove</button>
          </div>
          <button v-if="pack.links.length < 10" type="button" class="btn-secondary w-full" @click="pack.links.push({ title: '', url: '' })">Add a link</button>
        </fieldset>

        <div class="card p-4">
          <label for="pack-equipment" class="label">Equipment</label>
          <textarea id="pack-equipment" v-model="equipment" rows="4" class="input" placeholder="Track spikes&#10;Resistance band"></textarea>
          <p class="helper-text">One on each line.</p>
        </div>

        <fieldset class="card p-4">
          <legend class="sr-only">Questionnaires</legend>
          <h2 class="font-semibold text-gray-900" aria-hidden="true">Questionnaires</h2>
          <label v-for="f in forms" :key="f.id" class="flex items-center gap-3 min-h-[44px] text-gray-800">
            <input v-model="pack.questionnaire_ids" type="checkbox" :value="f.id" :disabled="pack.questionnaire_ids.length >= 10 && !pack.questionnaire_ids.includes(f.id)" class="w-5 h-5 accent-summit-800 flex-shrink-0" />
            <span class="min-w-0 break-words">{{ f.title }}</span>
          </label>
          <p class="mt-1 text-sm text-gray-600">{{ forms.length ? 'Need another?' : 'You have none yet. Training history and injury templates are ready to use.' }} <router-link to="/coach/questionnaires" class="font-medium text-summit-700">{{ forms.length ? 'Your questionnaires' : 'Make one' }}</router-link></p>
        </fieldset>

        <fieldset class="card p-4 space-y-4">
          <legend class="sr-only">Documents to ask for</legend>
          <div><h2 class="font-semibold text-gray-900" aria-hidden="true">Documents to ask for</h2><p class="text-sm text-gray-600">Ask only for what you need to plan their training.</p></div>
          <div v-for="(d, i) in pack.documents" :key="i" class="space-y-2">
            <input v-model="d.what" maxlength="120" class="input" placeholder="What you need" :aria-label="`Document ${i + 1}: what you need`" />
            <input v-model="d.reason" maxlength="300" class="input" placeholder="Why you need it" :aria-label="`Document ${i + 1}: why you need it`" />
            <button type="button" class="min-h-[44px] text-sm font-medium text-red-700" :aria-label="`Remove document ${i + 1}`" @click="pack.documents.splice(i, 1); saved = false">Remove</button>
          </div>
          <button v-if="pack.documents.length < 5" type="button" class="btn-secondary w-full" @click="pack.documents.push({ what: '', reason: '' })">Add a document</button>
        </fieldset>

        <label class="card p-4 flex items-start gap-3">
          <input v-model="pack.auto_send" type="checkbox" class="mt-0.5 w-5 h-5 accent-summit-800 flex-shrink-0" />
          <span class="text-sm text-gray-800"><strong class="block">Send it when an athlete joins</strong> You can also send it from an athlete's page. Changes reach athletes who get it after you save.</span>
        </label>

        <p v-if="error" role="alert" class="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">{{ error }}</p>
        <p v-if="saved" role="status" class="text-sm text-emerald-900 bg-emerald-50 rounded-lg px-3 py-2">Saved.</p>
        <button type="submit" class="btn-primary w-full" :disabled="busy">{{ busy ? 'Saving...' : 'Save' }}</button>
      </form>
    </div>
  </div>
</template>
