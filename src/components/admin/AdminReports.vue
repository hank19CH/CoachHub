<script setup lang="ts">
/** What people have reported: keep it, remove it, or suspend the account. Reviewed ones can be undone. */
import { onMounted, ref, watch } from 'vue'
import { formatDistanceToNow } from 'date-fns'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import ErrorState from '@/components/ui/ErrorState.vue'
import SuspendSheet from '@/components/admin/SuspendSheet.vue'
import AdminPerson from '@/components/admin/AdminPerson.vue'
import {
  adminError, getPerson, listReports, paymentWarning, reasonLabel, reasonSummary, resolveReport, restoreContent, type ReportItem, type ReportOutcome,
} from '@/services/admin'
import { signFiles } from '@/services/media'

const emit = defineEmits<{ (e: 'changed'): void }>()

const open = ref(true)
const items = ref<ReportItem[]>([])
const total = ref(0)
const files = ref(new Map<string, string | null>())
const loading = ref(true)
const failed = ref(false)

let latest = 0
async function load(more = false) {
  const mine = ++latest
  loading.value = true
  failed.value = false
  if (!more) items.value = []
  try {
    const page = await listReports(open.value, more ? items.value.length : 0)
    const links = await signFiles(page.items.flatMap(r => r.snapshot.media ?? []))
    if (mine !== latest) return
    for (const [k, v] of links) files.value.set(k, v)
    items.value.push(...page.items)
    total.value = page.total
  } catch (e) {
    console.error('Error loading reports:', e)
    if (mine === latest) failed.value = true
  } finally {
    if (mine === latest) loading.value = false
  }
}
onMounted(load)
watch(open, () => load())

const key = (r: ReportItem) => r.target_type + r.target_id
const isVideo = (url: string) => /\.(mp4|mov|webm|m4v)$/i.test(url)
const ago = (at: string) => formatDistanceToNow(new Date(at), { addSuffix: true })
const reported = (r: ReportItem) => (r.target_type === 'profile' ? r.snapshot.bio : r.snapshot.text) || ''
const outcome = (r: ReportItem) =>
  r.outcome === 'kept' ? 'No action' : r.outcome === 'suspended' ? 'Account suspended' : r.state === 'up' ? 'Removed, then put back' : 'Removed'

const busy = ref(false)
const error = ref('')
const removing = ref<ReportItem | null>(null)
const suspending = ref<{ item: ReportItem; warning?: string } | null>(null)
const viewing = ref<string | null>(null)

async function act(work: () => Promise<unknown>) {
  busy.value = true
  error.value = ''
  try {
    await work()
    removing.value = null
    suspending.value = null
    await load()
    emit('changed')
  } catch (e) {
    console.error('admin report:', e)
    error.value = adminError(e)
    removing.value = null
  } finally {
    busy.value = false
  }
}
const resolve = (r: ReportItem, as: ReportOutcome, reason?: string) => act(() => resolveReport(r, as, reason))

async function askSuspend(item: ReportItem) {
  busy.value = true
  error.value = ''
  try {
    const p = await getPerson(item.owner!.id)
    suspending.value = { item, warning: p ? paymentWarning(p) : undefined }
  } catch (e) {
    error.value = adminError(e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <div class="flex rounded-xl bg-gray-100 p-1 self-start" role="group" aria-label="Which reports">
      <button v-for="[value, label] in ([[true, 'To review'], [false, 'Reviewed']] as const)" :key="label" type="button" :aria-pressed="open === value"
        :class="['px-4 min-h-[40px] rounded-lg text-sm font-semibold', open === value ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600']" @click="open = value">{{ label }}</button>
    </div>
    <p v-if="error && !suspending" role="alert" class="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">{{ error }}</p>

    <ErrorState v-if="failed" message="The reports didn’t load." @retry="load()" />
    <p v-else-if="loading && !items.length" role="status" class="text-sm text-gray-600">Loading…</p>
    <p v-else-if="!items.length" class="text-sm text-gray-700">{{ open ? 'Nothing to review. You get a notification when something is reported.' : 'Nothing reviewed yet.' }}</p>

    <article v-for="r in items" :key="key(r)" class="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5 flex flex-col gap-3">
      <header class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <h2 class="text-base text-gray-900">{{ reasonSummary(r.reports.map(x => x.reason)) }}</h2>
          <p class="text-sm text-gray-600">{{ { post: 'Post', comment: 'Comment', profile: 'Profile' }[r.target_type] }}, {{ open ? `reported ${ago(r.first_at)}` : `reviewed ${ago(r.reviewed_at!)}` }}</p>
        </div>
        <span v-if="open && r.urgent" class="text-xs font-semibold rounded-full px-2.5 py-1 bg-red-100 text-red-800 flex-shrink-0">Check first</span>
        <span v-else-if="!open" class="text-xs font-semibold rounded-full px-2.5 py-1 bg-gray-100 text-gray-800 flex-shrink-0">{{ outcome(r) }}</span>
      </header>

      <div class="rounded-xl bg-gray-50 p-3 flex flex-col gap-2">
        <button v-if="r.owner" type="button" class="flex items-center gap-2 self-start min-h-[44px] text-left" @click="viewing = r.owner.id">
          <img :src="r.owner.avatar_url || '/default-avatar.svg'" alt="" class="avatar-sm bg-gray-200" />
          <span class="text-sm"><strong class="text-gray-900">{{ r.owner.display_name }}</strong> <span class="text-gray-600 underline">@{{ r.owner.username }}</span></span>
        </button>
        <p v-else class="text-sm text-gray-700">{{ r.snapshot.display_name }} (@{{ r.snapshot.username }}), account deleted</p>
        <p v-if="reported(r)" class="text-gray-900 whitespace-pre-wrap break-words">{{ reported(r) }}</p>
        <p v-else-if="!r.snapshot.media?.length" class="text-sm text-gray-600">{{ r.target_type === 'profile' ? 'No bio.' : 'No text.' }}</p>
        <div v-if="r.snapshot.media?.length" class="flex flex-wrap gap-2">
          <template v-for="url in r.snapshot.media" :key="url">
            <p v-if="!files.get(url)" class="text-sm text-gray-600">A photo or video that is no longer there.</p>
            <video v-else-if="isVideo(url)" :src="files.get(url)!" controls preload="metadata" class="max-h-72 rounded-lg bg-black" />
            <a v-else :href="files.get(url)!" target="_blank" rel="noopener"><img :src="files.get(url)!" alt="Reported photo" class="max-h-72 rounded-lg bg-gray-200" /></a>
          </template>
        </div>
        <p v-if="open && r.state === 'gone'" class="text-sm text-gray-700">{{ r.target_type === 'profile' ? 'This account has been deleted.' : 'Its author has since deleted it.' }}</p>
        <template v-else-if="open && (r.text_now ?? '') !== reported(r)">
          <p class="text-sm font-semibold text-gray-700">Changed since. It now says:</p>
          <p class="text-gray-900 whitespace-pre-wrap break-words">{{ r.text_now || 'Nothing' }}</p>
        </template>
      </div>

      <ul class="flex flex-col gap-1 text-sm text-gray-700">
        <li v-for="(x, i) in r.reports" :key="i" class="break-words">{{ x.reporter ? `@${x.reporter}` : 'A deleted account' }}: {{ reasonLabel(x.reason) }}<template v-if="x.details">. “{{ x.details }}”</template></li>
        <li v-if="r.owner?.removed_before" class="font-semibold text-gray-900">{{ r.owner.removed_before }} other {{ r.owner.removed_before === 1 ? 'thing' : 'things' }} by this account already acted on.</li>
      </ul>

      <div v-if="open" class="flex flex-wrap gap-2">
        <button type="button" class="btn-secondary min-h-[44px]" :disabled="busy" @click="resolve(r, 'kept')">{{ r.state === 'gone' ? 'Close' : r.target_type === 'profile' ? 'No action' : 'Keep it up' }}</button>
        <button v-if="r.target_type !== 'profile' && r.state !== 'gone'" type="button" class="btn min-h-[44px] bg-red-700 text-white hover:bg-red-800" :disabled="busy" @click="removing = r">Remove {{ r.target_type }}</button>
        <button v-if="r.owner && !r.owner.suspended && !r.owner.is_admin" type="button" class="btn min-h-[44px] text-red-700 hover:bg-red-50" :disabled="busy" @click="askSuspend(r)">Suspend account</button>
      </div>
      <button v-else-if="r.state === 'removed'" type="button" class="btn-secondary min-h-[44px] self-start" :disabled="busy" @click="act(() => restoreContent(r))">Put it back</button>
    </article>

    <button v-if="items.length && items.length < total" type="button" class="btn-secondary min-h-[44px] self-start" :disabled="loading" @click="load(true)">Show more</button>

    <ConfirmDialog :open="!!removing" :title="`Remove this ${removing?.target_type}?`" message="It disappears for everyone and its author is told. You can put it back from Reviewed." confirm-text="Remove" :loading="busy"
      @confirm="resolve(removing!, 'removed')" @cancel="removing = null" />
    <SuspendSheet v-if="suspending" :name="suspending.item.owner!.display_name" :warning="suspending.warning" :busy="busy" :error="error"
      @close="suspending = null; error = ''" @confirm="reason => resolve(suspending!.item, 'suspended', reason)" />
    <AdminPerson v-if="viewing" :id="viewing" @close="viewing = null" @changed="load(); emit('changed')" />
  </div>
</template>
