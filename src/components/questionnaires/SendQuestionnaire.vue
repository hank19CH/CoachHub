<script setup lang="ts">
/** Pick athletes, how often and from when. */
import { computed, onMounted, ref } from 'vue'
import BottomSheet from '@/components/ui/BottomSheet.vue'
import { useAuthStore } from '@/stores/auth'
import { fetchCoachAthletes } from '@/services/athletes'
import { getCoachGroups, getGroupMembers } from '@/services/groups'
import { sendForm } from '@/services/questionnaires'
import { REPEATS } from '@/utils/questionnaire'
import { reportError } from '@/utils/errorReporting'
import { today } from '@/utils/dates'

/** has: athletes who have it already */
const props = defineProps<{ formId: string; title: string; has: string[] }>()
const emit = defineEmits<{ close: []; sent: [message: string] }>()

const me = useAuthStore().user!.id
const athletes = ref<{ id: string; name: string }[]>([])
const groups = ref<{ id: string; name: string }[]>([])
const chosen = ref<string[]>([])
const every = ref<number | null>(null)
const start = ref(today())
const loaded = ref(false)
const busy = ref(false)
const error = ref('')
const free = computed(() => athletes.value.filter(a => !props.has.includes(a.id)))
const all = computed(() => free.value.length > 0 && chosen.value.length === free.value.length)

onMounted(async () => {
  try {
    const [roster, g] = await Promise.all([fetchCoachAthletes(me), getCoachGroups(me)])
    athletes.value = roster.map(r => ({ id: r.athlete_id, name: r.athlete.display_name ?? 'Athlete' }))
    groups.value = g
  } catch (e) {
    reportError(e, 'SendQuestionnaire')
    error.value = 'Your athletes could not be loaded. Close this and try again.'
  } finally {
    loaded.value = true
  }
})

async function addGroup(id: string) {
  try {
    const members = (await getGroupMembers(id)).map((m: { athlete_id: string }) => m.athlete_id)
    chosen.value = [...new Set([...chosen.value, ...free.value.filter(a => members.includes(a.id)).map(a => a.id)])]
  } catch (e) {
    reportError(e, 'SendQuestionnaire')
    error.value = 'That group could not be loaded. Pick athletes one by one.'
  }
}

async function send() {
  busy.value = true
  error.value = ''
  try {
    const sent = await sendForm(props.formId, chosen.value, start.value, every.value)
    const left = chosen.value.length - sent
    emit('sent', `Sent to ${sent} ${sent === 1 ? 'athlete' : 'athletes'}.${left ? ` ${left} ${left === 1 ? 'was' : 'were'} left out: they said no to it in the last 30 days, or already have it.` : ''}`)
  } catch (e) {
    reportError(e, 'SendQuestionnaire')
    error.value = 'It was not sent. Check the start date and try again.'
    busy.value = false
  }
}
</script>

<template>
  <BottomSheet :title="`Send ${title}`" @close="emit('close')">
    <div v-if="!loaded" class="h-32 animate-pulse bg-gray-100 rounded-xl"></div>
    <form v-else class="space-y-5" @submit.prevent="send">
      <p v-if="!free.length && !error" class="text-sm text-gray-700">{{ athletes.length ? 'Everyone you coach has this already.' : 'You have no athletes yet. Invite one from Athletes.' }}</p>
      <template v-else-if="free.length">
        <fieldset>
          <legend class="label">Athletes</legend>
          <div class="flex flex-wrap gap-2 mb-2">
            <button type="button" class="btn-secondary btn-sm" @click="chosen = all ? [] : free.map(a => a.id)">{{ all ? 'Clear' : 'Everyone' }}</button>
            <button v-for="g in groups" :key="g.id" type="button" class="btn-secondary btn-sm" @click="addGroup(g.id)">{{ g.name }}</button>
          </div>
          <div class="max-h-56 overflow-y-auto divide-y divide-gray-100 border border-gray-200 rounded-xl">
            <label v-for="a in free" :key="a.id" class="flex items-center gap-3 px-3 min-h-[44px] text-sm text-gray-900"><input v-model="chosen" type="checkbox" :value="a.id" /> {{ a.name }}</label>
          </div>
        </fieldset>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label for="send-every" class="label">How often</label>
            <select id="send-every" v-model="every" class="input"><option v-for="r in REPEATS" :key="r.label" :value="r.every">{{ r.label }}</option></select>
          </div>
          <div>
            <label for="send-start" class="label">From</label>
            <input id="send-start" v-model="start" type="date" :min="today()" required class="input" />
          </div>
        </div>
      </template>
      <p v-if="error" role="alert" class="text-sm text-red-700">{{ error }}</p>
      <button v-if="free.length" type="submit" class="btn-primary w-full" :disabled="busy || !chosen.length">{{ busy ? 'Sending...' : 'Send' }}</button>
    </form>
  </BottomSheet>
</template>
