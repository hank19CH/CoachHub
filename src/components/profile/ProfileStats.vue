<script setup lang="ts">
/** The stats this person chose to show. On your own profile, also where you choose them. */
import { computed, ref, watch } from 'vue'
import BottomSheet from '@/components/ui/BottomSheet.vue'
import { useAuthStore } from '@/stores/auth'
import { fetchPersonalBests } from '@/services/progress'
import { bestKey, describeStat, getProfileStats, MAX_SHOWN_STATS, saveShownStats, type ProfileStat } from '@/services/profileStats'
import { reportError } from '@/utils/errorReporting'
import { formatPbValue } from '@/utils/setResults'

const props = defineProps<{ userId: string; own: boolean }>()
const authStore = useAuthStore()
const stats = ref<ProfileStat[]>([])
const cards = computed(() => stats.value.map(s => ({ ...describeStat(s), key: s.key, selfReported: s.self_reported })))

watch(() => props.userId, load, { immediate: true })
async function load() {
  stats.value = []
  try {
    const id = props.userId
    const found = await getProfileStats(id)
    if (id === props.userId) stats.value = found
  } catch (e) {
    console.error('Error loading profile stats:', e) // the rest of the profile still works
  }
}

const options = ref<{ key: string; label: string; detail: string }[] | null>(null)
const chosen = ref<string[]>([])
const saving = ref(false)

async function open() {
  try {
    const bests = await fetchPersonalBests(props.userId)
    options.value = [
      ...(authStore.isCoach ? [{ key: 'athletes', label: 'Athletes coached', detail: 'How many you coach now' }] : []),
      { key: 'sessions', label: 'Sessions finished', detail: 'Your total on CoachHub' },
      ...bests.map(b => ({
        key: bestKey(b), label: b.exercise_name,
        detail: formatPbValue(b.pb_type, Number(b.value)) + (b.source === 'self_reported' ? ', shown as self-reported' : ''),
      })),
    ]
    // Read again rather than kept from the last visit: a best may have gone since
    chosen.value = stats.value.map(s => s.key)
  } catch (e) {
    reportError(e, 'ProfileStats')
  }
}
async function save() {
  saving.value = true
  try {
    await saveShownStats(props.userId, chosen.value)
    options.value = null
    await load()
  } catch (e) {
    reportError(e, 'ProfileStats')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <section v-if="cards.length || own" class="px-4 pb-6" aria-label="Stats">
    <dl v-if="cards.length" class="grid grid-cols-2 sm:grid-cols-3 gap-3">
      <div v-for="c in cards" :key="c.key" class="card p-3 text-center flex flex-col-reverse justify-end">
        <dt class="text-xs text-gray-600 mt-1 break-words">{{ c.label }}<span v-if="c.selfReported" class="block">Self-reported</span></dt>
        <dd class="text-xl font-bold text-gray-900">{{ c.value }}</dd>
      </div>
    </dl>
    <button v-if="own" type="button" class="w-full min-h-[44px] mt-2 text-sm font-medium text-summit-700" @click="open">
      {{ cards.length ? 'Change the stats you show' : 'Show stats on your profile' }}
    </button>

    <BottomSheet v-if="options" title="Stats on your profile" @close="options = null">
      <p class="text-sm text-gray-600 mb-3">
        Pick up to {{ MAX_SHOWN_STATS }}. Anyone who can see your profile sees them. Nothing else from your dashboard is shown.
      </p>
      <form @submit.prevent="save">
        <ul class="divide-y divide-gray-100">
          <li v-for="o in options" :key="o.key">
            <label class="flex items-center gap-3 py-3 min-h-[44px]">
              <input v-model="chosen" type="checkbox" :value="o.key" class="w-5 h-5 flex-shrink-0 accent-summit-800"
                :disabled="chosen.length >= MAX_SHOWN_STATS && !chosen.includes(o.key)" />
              <span class="min-w-0">
                <span class="block font-medium text-gray-900 break-words">{{ o.label }}</span>
                <span class="block text-sm text-gray-600">{{ o.detail }}</span>
              </span>
            </label>
          </li>
        </ul>
        <button type="submit" class="btn-primary w-full mt-4" :disabled="saving">{{ saving ? 'Saving...' : 'Save' }}</button>
      </form>
    </BottomSheet>
  </section>
</template>
