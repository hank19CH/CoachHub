<script setup lang="ts">
/** Search coaches by name, place, sport or specialty. */
import { onMounted, onUnmounted, ref, watch } from 'vue'
import PageHeader from '@/components/ui/PageHeader.vue'
import StarRating from '@/components/store/StarRating.vue'
import { useAuthStore } from '@/stores/auth'
import { plansService } from '@/services/plans'
import { COACHES_PER_PAGE, findCoaches, priceLabel, type CoachResult } from '@/services/store'

const authStore = useAuthStore()
const query = ref('')
const sportId = ref<string | null>(null)
const sports = ref<{ id: string; name: string }[]>([])
const coaches = ref<CoachResult[]>([])
const loading = ref(true)
const failed = ref(false)
const more = ref(false)

let timer: ReturnType<typeof setTimeout> | undefined
let latest = 0
async function search(append = false) {
  const mine = ++latest // ignore answers that arrive after a newer search
  loading.value = true
  failed.value = false
  try {
    const found = await findCoaches(query.value.trim(), sportId.value, append ? coaches.value.length : 0)
    if (mine !== latest) return
    coaches.value = append ? [...coaches.value, ...found] : found
    more.value = found.length === COACHES_PER_PAGE
  } catch (e) {
    console.error('find coaches:', e)
    if (mine === latest) failed.value = true
  } finally {
    if (mine === latest) loading.value = false
  }
}
watch(query, () => { clearTimeout(timer); timer = setTimeout(search, 300) })
watch(sportId, () => { clearTimeout(timer); search() })
onUnmounted(() => clearTimeout(timer))

onMounted(async () => {
  search()
  try { sports.value = await plansService.getSports() } catch (e) { console.error('sports:', e) }
  // Start with the athlete's own sport if it's there to choose
  const mine = authStore.profile?.sport_ids?.[0]
  if (authStore.isAthlete && mine && sports.value.some(s => s.id === mine) && !query.value && !sportId.value) sportId.value = mine
})

const chips = (c: CoachResult) => [...new Set([...c.sports, ...c.specialties])].slice(0, 4)
const facts = (c: CoachResult) => [c.location, c.experience_years ? `${c.experience_years} years coaching` : ''].filter(Boolean).join(' · ')
</script>

<template>
  <div class="pb-20">
    <PageHeader title="Find a coach" show-back />
    <div class="max-w-2xl mx-auto px-4 py-4 flex flex-col gap-3">
      <input v-model="query" type="search" aria-label="Search coaches" placeholder="Name, place or specialty" autocomplete="off" class="input" />
      <select v-model="sportId" aria-label="Sport" class="input">
        <option :value="null">Any sport</option>
        <option v-for="s in sports" :key="s.id" :value="s.id">{{ s.name }}</option>
      </select>

      <div v-if="failed" class="text-center py-6">
        <p class="text-sm text-gray-700 mb-2">Search didn’t work.</p>
        <button type="button" class="btn-secondary" @click="search()">Try again</button>
      </div>
      <p v-else-if="loading && !coaches.length" role="status" class="text-sm text-gray-600 py-6 text-center">Looking for coaches…</p>
      <div v-else-if="!coaches.length" class="text-center py-8 flex flex-col items-center gap-3">
        <p class="text-sm text-gray-700">No coaches match{{ sportId || query.trim() ? '' : ' yet' }}.</p>
        <button v-if="sportId || query.trim()" type="button" class="btn-secondary" @click="query = ''; sportId = null">Show all coaches</button>
      </div>

      <ul v-else class="flex flex-col gap-3">
        <li v-for="c in coaches" :key="c.id">
          <router-link :to="`/store/${c.username}`" class="bg-white rounded-2xl border border-gray-200 hover:border-summit-300 p-4 flex gap-4">
            <img :src="c.avatar_url || '/default-avatar.svg'" alt="" class="w-14 h-14 rounded-full object-cover bg-gray-200 flex-shrink-0" />
            <span class="min-w-0 flex-1 flex flex-col gap-1.5">
              <span class="flex items-start justify-between gap-3">
                <strong class="text-gray-900 truncate">{{ c.display_name }}</strong>
                <span v-if="c.rating" class="inline-flex items-center gap-1 text-sm text-gray-700 flex-shrink-0"><StarRating :value="c.rating" /> ({{ c.review_count }})</span>
              </span>
              <span v-if="c.headline" class="text-sm text-gray-800 line-clamp-2 break-words">{{ c.headline }}</span>
              <span v-if="facts(c)" class="text-sm text-gray-600">{{ facts(c) }}</span>
              <span v-if="chips(c).length" class="flex flex-wrap gap-1.5">
                <span v-for="s in chips(c)" :key="s" class="text-xs font-medium text-summit-800 bg-summit-50 rounded-full px-2 py-0.5">{{ s }}</span>
              </span>
              <span class="text-sm font-semibold text-gray-900">
                {{ c.from_price_cents !== null ? `From ${priceLabel({ price_cents: c.from_price_cents, currency: c.from_currency!, billing_interval: c.from_interval })}` : 'Taking applications' }}
              </span>
            </span>
          </router-link>
        </li>
      </ul>
      <button v-if="more && !failed" type="button" class="btn-secondary min-h-[44px]" :disabled="loading" @click="search(true)">{{ loading ? 'Loading…' : 'Show more' }}</button>
    </div>
  </div>
</template>
