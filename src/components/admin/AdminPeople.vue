<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { formatDistanceToNow } from 'date-fns'
import ErrorState from '@/components/ui/ErrorState.vue'
import AdminPerson from '@/components/admin/AdminPerson.vue'
import { listPeople, type PeopleFilter, type PersonRow } from '@/services/admin'
import { shortDate } from '@/services/store'

const FILTERS: { value: PeopleFilter; label: string }[] = [
  { value: 'all', label: 'Everyone' }, { value: 'coach', label: 'Coaches' }, { value: 'athlete', label: 'Athletes' },
  { value: 'follower', label: 'Followers' }, { value: 'suspended', label: 'Suspended' },
]
const TYPES = { coach: 'Coach', athlete: 'Athlete', follower: 'Follower' }

const search = ref('')
const filter = ref<PeopleFilter>('all')
const items = ref<PersonRow[]>([])
const total = ref(0)
const loading = ref(true)
const failed = ref(false)
const viewing = ref<string | null>(null)

let latest = 0 // an older, slower answer must not replace a newer one
async function load(more = false) {
  const mine = ++latest
  loading.value = true
  failed.value = false
  try {
    const page = await listPeople(search.value.trim(), filter.value, more ? items.value.length : 0)
    if (mine !== latest) return
    items.value = more ? [...items.value, ...page.items] : page.items
    total.value = page.total
  } catch (e) {
    console.error('Error loading people:', e)
    if (mine === latest) failed.value = true
  } finally {
    if (mine === latest) loading.value = false
  }
}
onMounted(load)
let wait: ReturnType<typeof setTimeout>
watch(search, () => { clearTimeout(wait); wait = setTimeout(load, 300) })
watch(filter, () => load())
const seen = (p: PersonRow) => (p.last_sign_in_at ? `signed in ${formatDistanceToNow(new Date(p.last_sign_in_at), { addSuffix: true })}` : 'never signed in')
</script>

<template>
  <div class="flex flex-col gap-4">
    <div>
      <label class="label" for="people-search">Search by name, username or email</label>
      <input id="people-search" v-model="search" type="search" class="input" autocomplete="off" />
    </div>
    <div class="flex gap-2 overflow-x-auto -mx-4 px-4" role="group" aria-label="Show">
      <button v-for="f in FILTERS" :key="f.value" type="button" :aria-pressed="filter === f.value"
        :class="['px-4 min-h-[40px] rounded-full text-sm font-semibold whitespace-nowrap border', filter === f.value ? 'bg-summit-800 text-white border-summit-800' : 'bg-white text-gray-700 border-gray-300']" @click="filter = f.value">{{ f.label }}</button>
    </div>

    <ErrorState v-if="failed" message="The list didn’t load." @retry="load()" />
    <p v-else-if="loading && !items.length" role="status" class="text-sm text-gray-600">Loading…</p>
    <p v-else-if="!items.length" class="text-sm text-gray-700">{{ search.trim() ? 'Nobody matches that.' : 'Nobody here.' }}</p>
    <template v-else>
      <p class="text-sm text-gray-600" role="status">{{ total }} {{ total === 1 ? 'account' : 'accounts' }}</p>
      <ul class="bg-white rounded-2xl border border-gray-200 divide-y divide-gray-100 overflow-hidden">
        <li v-for="p in items" :key="p.id">
          <button type="button" class="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-gray-50" @click="viewing = p.id">
            <img :src="p.avatar_url || '/default-avatar.svg'" alt="" class="avatar-md bg-gray-200 flex-shrink-0" />
            <span class="flex-1 min-w-0">
              <strong class="block text-sm text-gray-900 truncate">{{ p.display_name }} <span class="font-normal text-gray-600">@{{ p.username }}</span></strong>
              <span class="block text-sm text-gray-600 truncate">{{ p.email }}</span>
              <span class="block text-sm text-gray-600">Joined {{ shortDate(p.created_at) }}, {{ seen(p) }}</span>
            </span>
            <span :class="['text-xs font-semibold rounded-full px-2.5 py-1 flex-shrink-0', p.suspended ? 'bg-red-100 text-red-800' : 'bg-gray-100 text-gray-800']">{{ p.suspended ? 'Suspended' : TYPES[p.user_type] }}</span>
          </button>
        </li>
      </ul>
      <button v-if="items.length < total" type="button" class="btn-secondary min-h-[44px] self-start" :disabled="loading" @click="load(true)">Show more</button>
    </template>

    <AdminPerson v-if="viewing" :id="viewing" @close="viewing = null" @changed="load()" />
  </div>
</template>
