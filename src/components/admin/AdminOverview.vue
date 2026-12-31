<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { formatDistanceToNow } from 'date-fns'
import { reportError } from '@/utils/errorReporting'
import { actionLabel, listLocked, type LockedAccount, type Overview } from '@/services/admin'

const props = defineProps<{ overview: Overview }>()

const locked = ref<LockedAccount[]>([])
onMounted(async () => {
  try { locked.value = await listLocked() } catch (e) { reportError(e, 'locked accounts') }
})

const people = computed(() => props.overview.coaches + props.overview.athletes + props.overview.followers)
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const todo = computed(() => [
  props.overview.open_reports && { to: '/admin/reports', text: `${plural(props.overview.open_reports, 'report')} to review` },
  props.overview.errors && { to: '/admin/errors', text: `${plural(props.overview.errors, 'kind of error', 'kinds of error')} in the app` },
].filter(x => !!x))
const week = computed(() => [
  { label: 'New accounts', value: props.overview.joined },
  { label: 'People who took part', value: props.overview.took_part },
  { label: 'Posts', value: props.overview.posts },
  { label: 'Sessions finished', value: props.overview.sessions_done },
])
const accounts = computed(() => [
  { label: 'Coaches', value: props.overview.coaches },
  { label: 'Coaches with athletes', value: props.overview.coaches_with_athletes },
  { label: 'Athletes', value: props.overview.athletes },
  { label: 'Followers', value: props.overview.followers },
  { label: 'Haven’t finished setting up', value: props.overview.unfinished },
  { label: 'Suspended', value: props.overview.suspended },
])
const ago = (at: string) => formatDistanceToNow(new Date(at), { addSuffix: true })
</script>

<template>
  <div class="flex flex-col gap-6">
    <section aria-labelledby="todo-h">
      <h2 id="todo-h" class="text-lg text-gray-900 mb-2">Needs you</h2>
      <p v-if="!todo.length" class="text-sm text-gray-700">Nothing right now.</p>
      <ul v-else class="flex flex-col gap-2">
        <li v-for="t in todo" :key="t.to">
          <router-link :to="t.to" class="flex items-center justify-between gap-3 min-h-[52px] px-4 rounded-xl bg-red-50 text-red-900 font-semibold hover:bg-red-100">
            {{ t.text }}<span class="text-sm underline">Open</span>
          </router-link>
        </li>
      </ul>
    </section>

    <section v-if="locked.length" aria-labelledby="locked-h" class="bg-white rounded-2xl border border-gray-200 p-5">
      <h2 id="locked-h" class="text-lg text-gray-900">Locked because of their age or where they live</h2>
      <p class="text-sm text-gray-600 mb-2">Their information is still stored. The terms let you delete it after 30 days.</p>
      <ul class="divide-y divide-gray-100">
        <li v-for="p in locked" :key="p.id" class="flex justify-between gap-3 py-2 text-sm">
          <span class="min-w-0 truncate text-gray-900">{{ p.display_name }} <span class="text-gray-600">@{{ p.username }}</span></span>
          <span class="flex-shrink-0 text-gray-600">{{ ago(p.since) }}</span>
        </li>
      </ul>
    </section>

    <section aria-labelledby="week-h" class="bg-white rounded-2xl border border-gray-200 p-5">
      <h2 id="week-h" class="text-lg text-gray-900 mb-3">Last 7 days</h2>
      <dl class="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-4">
        <div v-for="x in week" :key="x.label" class="flex flex-col-reverse justify-end">
          <dt class="text-sm text-gray-600">{{ x.label }}</dt>
          <dd class="text-2xl font-bold text-gray-900">{{ x.value }}</dd>
        </div>
      </dl>
      <p class="text-sm text-gray-600 mt-3">Taking part means posting, commenting, liking, messaging or finishing a session.</p>
    </section>

    <div class="grid gap-6 md:grid-cols-2 items-start">
      <section aria-labelledby="accounts-h" class="bg-white rounded-2xl border border-gray-200 p-5">
        <h2 id="accounts-h" class="text-lg text-gray-900 mb-2">{{ plural(people, 'account') }}</h2>
        <dl class="divide-y divide-gray-100">
          <div v-for="x in accounts" :key="x.label" class="flex justify-between gap-3 py-2 text-sm">
            <dt class="text-gray-700">{{ x.label }}</dt><dd class="font-semibold text-gray-900">{{ x.value }}</dd>
          </div>
          <div class="flex justify-between gap-3 py-2 text-sm">
            <dt class="text-gray-700">AI program imports this month</dt><dd class="font-semibold text-gray-900">US${{ Number(overview.ai_cost_usd).toFixed(2) }}</dd>
          </div>
        </dl>
      </section>

      <section aria-labelledby="recent-h" class="bg-white rounded-2xl border border-gray-200 p-5">
        <h2 id="recent-h" class="text-lg text-gray-900 mb-2">What admins did</h2>
        <p v-if="!overview.recent.length" class="text-sm text-gray-700">Nothing yet. Anything you remove, suspend or change is listed here.</p>
        <ul v-else class="divide-y divide-gray-100">
          <li v-for="a in overview.recent" :key="a.id" class="py-2 text-sm">
            <p class="text-gray-900">{{ actionLabel(a.action, a.username) }}</p>
            <p v-if="a.details" class="text-gray-700 break-words">{{ a.details }}</p>
            <p class="text-gray-600">{{ a.admin ?? 'A former admin' }}, {{ ago(a.created_at) }}</p>
          </li>
        </ul>
      </section>
    </div>
  </div>
</template>
