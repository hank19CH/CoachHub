<script setup lang="ts">
/** The top of the coach's dashboard: today in four numbers, then the athletes who need something from them. */
import { computed, onMounted, ref } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { fetchCoachOverview, type CoachOverview } from '@/services/progress'
import { needsAttention } from '@/utils/progress'

const FEW = 5
const authStore = useAuthStore()
const overview = ref<CoachOverview | null>(null)
const failed = ref(false)
const all = ref(false)

onMounted(load)
async function load() {
  failed.value = false
  try {
    overview.value = await fetchCoachOverview(authStore.user!.id)
  } catch (e) {
    console.error('Error loading the coach overview:', e)
    failed.value = true
  }
}

const people = computed(() => needsAttention(overview.value?.athletes ?? []))
const shown = computed(() => (all.value ? people.value : people.value.slice(0, FEW)))
const tiles = computed(() => {
  const o = overview.value!
  return [
    { label: 'Athletes', value: o.athletes.length },
    { label: 'Sessions done today', value: `${o.today.done} of ${o.today.planned}` },
    { label: 'Checked in today, of those who share', value: `${o.checkedIn} of ${o.sharingCheckIns}` },
    { label: 'Waiting for feedback', value: o.athletes.reduce((n, a) => n + a.signals.waiting, 0) },
  ]
})
const store = computed(() => {
  const o = overview.value!
  return [
    o.applications && `${o.applications} ${o.applications === 1 ? 'person has' : 'people have'} applied to train with you`,
    o.servicesToDeliver && `${o.servicesToDeliver} paid ${o.servicesToDeliver === 1 ? 'service' : 'services'} to deliver`,
  ].filter(Boolean) as string[]
})
</script>

<template>
  <div v-if="failed" class="card p-4 flex items-center justify-between gap-3 text-sm text-gray-700">
    Your overview could not be loaded. <button class="btn-secondary btn-sm" @click="load">Try again</button>
  </div>
  <div v-else-if="!overview" class="card h-48 animate-pulse bg-gray-100"></div>
  <div v-else class="space-y-6">
    <router-link v-for="line in store" :key="line" to="/coach/store" class="card p-4 flex items-center justify-between gap-3 border-summit-200 bg-summit-50 font-medium text-summit-800">
      {{ line }} <span class="text-sm font-semibold flex-shrink-0">Open store</span>
    </router-link>

    <div v-if="!overview.athletes.length" class="card p-6 text-center">
      <p class="font-medium text-gray-900">No athletes yet</p>
      <p class="text-sm text-gray-600 mt-1 mb-4">Invite one and the sessions you set them show up here.</p>
      <router-link to="/coach/athletes" class="btn-primary">Invite an athlete</router-link>
    </div>
    <template v-else>
      <dl class="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div v-for="t in tiles" :key="t.label" class="card p-4 flex flex-col-reverse justify-end">
          <dt class="text-xs text-gray-600 mt-1">{{ t.label }}</dt>
          <dd class="text-2xl font-bold text-gray-900">{{ t.value }}</dd>
        </div>
      </dl>

      <section>
        <h2 class="text-lg font-semibold text-gray-900 mb-3">Needs your attention</h2>
        <p v-if="!people.length" class="card p-4 text-sm text-gray-700">Nobody right now. Everyone has training planned and nothing is waiting for you.</p>
        <ul v-else class="card divide-y divide-gray-100">
          <li v-for="a in shown" :key="a.id">
            <router-link :to="`/coach/athletes/${a.id}`" class="flex items-center gap-3 p-3 hover:bg-gray-50">
              <img :src="a.avatar_url || '/default-avatar.svg'" alt="" class="w-10 h-10 rounded-full object-cover bg-gray-200 flex-shrink-0" />
              <span class="min-w-0">
                <span class="block font-medium text-gray-900 truncate">{{ a.name }}</span>
                <span v-for="r in a.reasons" :key="r.text" class="block text-sm" :class="r.urgent ? 'text-red-700 font-medium' : 'text-gray-600'">{{ r.text }}</span>
              </span>
            </router-link>
          </li>
        </ul>
        <button v-if="people.length > FEW" class="btn-secondary w-full mt-3" @click="all = !all">{{ all ? 'Show fewer' : `Show all ${people.length}` }}</button>
      </section>
    </template>
  </div>
</template>
