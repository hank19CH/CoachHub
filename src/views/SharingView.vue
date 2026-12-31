<script setup lang="ts">
/** The athlete decides, coach by coach, what is shared beyond that coach's own sessions. */
import { computed, onMounted, ref } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { fetchMyCoaches, type MyCoach } from '@/services/account'
import { describeShare, fetchNotices, fetchShares, setSharing, shareDay, SHARE_KINDS, SHARE_LABELS, type Share, type ShareKind } from '@/services/sharing'
import { reportError } from '@/utils/errorReporting'
import PauseRequests from '@/components/athlete/PauseRequests.vue'
import PageHeader from '@/components/ui/PageHeader.vue'

const me = useAuthStore().user!.id
const coaches = ref<MyCoach[]>([])
const shares = ref<Share[]>([])
const notices = ref<Record<string, string>>({})
const loaded = ref(false)
const failed = ref(false)
const busy = ref('')
const error = ref('')

onMounted(load)
async function load() {
  failed.value = false
  try {
    ;[coaches.value, shares.value, notices.value] = await Promise.all([fetchMyCoaches(me), fetchShares({ athlete_id: me }), fetchNotices()])
    loaded.value = true
  } catch (e) {
    reportError(e, 'SharingView')
    failed.value = true
  }
}

const open = (coachId: string, kind: ShareKind) =>
  shares.value.find(s => s.coach_id === coachId && s.kind === kind && !s.closed_at)
const record = computed(() => shares.value.filter(s => s.answered_at))
const coachName = (id: string) => coaches.value.find(c => c.id === id)?.display_name ?? 'A former coach'

async function answer(coachId: string, kind: ShareKind, share: boolean) {
  busy.value = coachId + kind
  error.value = ''
  try {
    await setSharing(coachId, kind, share, notices.value[kind]!)
    shares.value = await fetchShares({ athlete_id: me })
  } catch (e) {
    reportError(e, 'SharingView')
    error.value = 'Your choice was not saved. Reload the page and try again.'
  } finally {
    busy.value = ''
  }
}
</script>

<template>
  <div class="pb-20">
    <PageHeader title="What your coaches see" show-back back-to="/settings" />
    <div class="max-w-2xl mx-auto p-4 space-y-4">
      <div v-if="failed" class="card p-4 flex items-center justify-between gap-3 text-sm text-gray-700">
        This could not be loaded. <button class="btn-secondary btn-sm" @click="load">Try again</button>
      </div>
      <div v-else-if="!loaded" class="card h-48 animate-pulse bg-gray-100"></div>
      <template v-else>
        <p class="text-sm text-gray-700">
          A coach you accept sees your profile and the sessions they set for you: whether you did them, your results and your notes.
          Anything more is up to you, and you can stop at any time.
          <router-link to="/privacy/health" class="font-medium text-summit-700">How we handle health information</router-link>
        </p>
        <p v-if="error" role="alert" class="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">{{ error }}</p>
        <p v-if="!coaches.length" class="card p-4 text-sm text-gray-700">You don't have a coach on CoachHub, so nothing is shared.</p>

        <section v-for="coach in coaches" :key="coach.id" class="card divide-y divide-gray-100">
          <h2 class="p-4 font-semibold text-gray-900">{{ coach.display_name }}</h2>
          <div v-for="kind in SHARE_KINDS" :key="kind" class="p-4 space-y-3" :class="open(coach.id, kind)?.status === 'requested' && 'bg-summit-50'">
            <div>
              <h3 class="font-medium text-gray-900">{{ SHARE_LABELS[kind] }}</h3>
              <p class="text-sm text-gray-600">{{ notices[kind] }}</p>
            </div>
            <template v-if="open(coach.id, kind)?.status === 'requested'">
              <p class="text-sm font-medium text-summit-800">{{ coach.display_name }} asked to see this on {{ shareDay(open(coach.id, kind)!.requested_at) }}.</p>
              <div class="flex gap-3">
                <button class="btn-secondary flex-1" :disabled="!!busy" @click="answer(coach.id, kind, false)">Don't share</button>
                <button class="btn-primary flex-1" :disabled="!!busy" @click="answer(coach.id, kind, true)">Share</button>
              </div>
            </template>
            <div v-else class="flex items-center justify-between gap-3">
              <span class="text-sm" :class="open(coach.id, kind) ? 'font-medium text-green-800' : 'text-gray-600'">
                {{ open(coach.id, kind) ? `Shared since ${shareDay(open(coach.id, kind)!.answered_at)}` : 'Not shared' }}
              </span>
              <button class="btn-secondary btn-sm flex-shrink-0" :disabled="!!busy"
                :aria-label="`${open(coach.id, kind) ? 'Stop sharing' : 'Share'} ${SHARE_LABELS[kind].toLowerCase()} with ${coach.display_name}`"
                @click="answer(coach.id, kind, !open(coach.id, kind))">
                {{ open(coach.id, kind) ? 'Stop sharing' : 'Share' }}
              </button>
            </div>
          </div>
          <PauseRequests class="p-4" :coach-id="coach.id" :name="coach.display_name" />
        </section>

        <router-link to="/questionnaires" class="card p-4 block">
          <span class="block font-medium text-gray-900">Questionnaire answers</span>
          <span class="block text-sm text-gray-600">You share these one set at a time. See and change who has them.</span>
        </router-link>

        <router-link to="/documents" class="card p-4 block">
          <span class="block font-medium text-gray-900">My documents</span>
          <span class="block text-sm text-gray-600">You share these one at a time. See and change who has them.</span>
        </router-link>

        <router-link to="/notes" class="card p-4 block">
          <span class="block font-medium text-gray-900">Training notes</span>
          <span class="block text-sm text-gray-600">You share yours one at a time. A coach always sees the notes they wrote while they coach you.</span>
        </router-link>

        <details v-if="record.length" class="card p-4">
          <summary class="font-semibold text-gray-900 cursor-pointer">Your record</summary>
          <ul class="mt-3 divide-y divide-gray-100 text-sm">
            <li v-for="s in record" :key="s.id" class="py-3">
              <p class="font-medium text-gray-900">{{ SHARE_LABELS[s.kind] }}, {{ coachName(s.coach_id) }}</p>
              <p class="text-gray-700">{{ describeShare(s) }}</p>
              <p v-if="s.notice" class="text-gray-600">You were shown: "{{ s.notice }}"</p>
            </li>
          </ul>
        </details>
      </template>
    </div>
  </div>
</template>
