<script setup lang="ts">
import { computed, ref } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { REPORT_REASONS, blockUser, submitReport, type ReportReason, type ReportTarget } from '@/services/safety'
import { reportActionError } from '@/utils/errorReporting'

/** "…" button with Report and Block, for someone else's post, comment or profile. */
const props = defineProps<{
  target: ReportTarget
  targetId: string
  userId: string
  username: string
}>()

const emit = defineEmits<{ (e: 'blocked', userId: string): void }>()

const authStore = useAuthStore()
const step = ref<'closed' | 'menu' | 'report' | 'reported' | 'block'>('closed')
const reason = ref<ReportReason | null>(null)
const details = ref('')
const busy = ref(false)

/** Private accounts' names are hidden from people who don't follow them */
const handle = computed(() => (props.username ? `@${props.username}` : 'this account'))
const visible = computed(() => !!authStore.user && authStore.user.id !== props.userId)

function open() {
  reason.value = null
  details.value = ''
  step.value = 'menu'
}

function close() {
  if (!busy.value) step.value = 'closed'
}

async function sendReport() {
  if (!reason.value) return
  busy.value = true
  try {
    await submitReport(props.target, props.targetId, reason.value, details.value)
    step.value = 'reported'
  } catch (e) {
    reportActionError(e, 'report')
  } finally {
    busy.value = false
  }
}

async function confirmBlock() {
  if (!authStore.user) return
  busy.value = true
  try {
    await blockUser(authStore.user.id, props.userId)
    step.value = 'closed'
    emit('blocked', props.userId)
  } catch (e) {
    reportActionError(e, 'block')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <button
    v-if="visible"
    type="button"
    class="p-1 text-gray-400 hover:text-gray-700 transition-colors"
    :aria-label="`More options for this ${target} by ${handle}`"
    @click.stop="open"
  >
    <svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5" viewBox="0 0 24 24" fill="currentColor">
      <circle cx="5" cy="12" r="1.75" /><circle cx="12" cy="12" r="1.75" /><circle cx="19" cy="12" r="1.75" />
    </svg>
  </button>

  <Teleport to="body">
    <div
      v-if="step !== 'closed'"
      class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50"
      @click.self="close"
      @keydown.esc="close"
    >
      <div
        role="dialog"
        aria-modal="true"
        class="bg-white w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl p-4 pb-6 max-h-[85vh] overflow-y-auto shadow-xl"
      >
        <div v-if="step === 'menu'" class="space-y-1">
          <button type="button" class="w-full min-h-[48px] px-3 text-left font-medium text-gray-900 rounded-xl hover:bg-gray-50" @click="step = 'report'">
            Report this {{ target }}
          </button>
          <button type="button" class="w-full min-h-[48px] px-3 text-left font-medium text-red-600 rounded-xl hover:bg-red-50" @click="step = 'block'">
            Block {{ handle }}
          </button>
          <button type="button" class="w-full min-h-[48px] px-3 text-left text-gray-600 rounded-xl hover:bg-gray-50" @click="close">
            Cancel
          </button>
        </div>

        <form v-else-if="step === 'report'" @submit.prevent="sendReport">
          <h3 class="text-lg font-semibold text-gray-900">Report this {{ target }}</h3>
          <p class="text-sm text-gray-600 mb-3">They won't be told who reported it.</p>
          <label
            v-for="r in REPORT_REASONS"
            :key="r.value"
            class="flex items-center gap-3 min-h-[44px] px-2 rounded-xl hover:bg-gray-50 text-sm text-gray-900"
          >
            <input v-model="reason" type="radio" name="report-reason" :value="r.value" class="accent-summit-800" />
            {{ r.label }}
          </label>
          <textarea
            v-model="details"
            rows="2"
            maxlength="1000"
            aria-label="More details"
            placeholder="Add details (optional)"
            class="input w-full mt-2 text-base"
          ></textarea>
          <div class="flex gap-3 mt-4">
            <button type="button" class="flex-1 btn-secondary" :disabled="busy" @click="close">Cancel</button>
            <button type="submit" class="flex-1 btn-primary" :disabled="busy || !reason">
              {{ busy ? 'Sending…' : 'Send report' }}
            </button>
          </div>
        </form>

        <div v-else-if="step === 'reported'">
          <h3 class="text-lg font-semibold text-gray-900">Report sent</h3>
          <p class="text-sm text-gray-600 mb-4">Thank you. If you'd rather not see {{ handle }} again, you can block them.</p>
          <div class="flex gap-3">
            <button type="button" class="flex-1 btn-secondary" @click="step = 'block'">Block</button>
            <button type="button" class="flex-1 btn-primary" @click="close">Done</button>
          </div>
        </div>

        <div v-else>
          <h3 class="text-lg font-semibold text-gray-900 mb-2">Block {{ handle }}?</h3>
          <p class="text-sm text-gray-600">
            You won't see each other's profile, posts, comments or messages, and any follows between you end.
            They won't be told. You can unblock them in Settings.
          </p>
          <p class="text-sm text-gray-600 mt-2 mb-4">
            If one of you coaches the other, workouts and results still come through.
          </p>
          <div class="flex gap-3">
            <button type="button" class="flex-1 btn-secondary" :disabled="busy" @click="close">Cancel</button>
            <button type="button" class="flex-1 btn bg-red-600 text-white hover:bg-red-700" :disabled="busy" @click="confirmBlock">
              {{ busy ? 'Blocking…' : 'Block' }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>
