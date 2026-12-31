<script setup lang="ts">
/** One account: what an admin needs to help them or act on them. No messages or training data. */
import { computed, onMounted, ref } from 'vue'
import { formatDistanceToNow } from 'date-fns'
import BottomSheet from '@/components/ui/BottomSheet.vue'
import SuspendSheet from '@/components/admin/SuspendSheet.vue'
import { actionLabel, adminError, getPerson, paymentWarning, setFreePlan, suspend, unsuspend, type FreePlan, type Person } from '@/services/admin'
import { shortDate } from '@/services/store'

const props = defineProps<{ id: string }>()
const emit = defineEmits<{ (e: 'close'): void; (e: 'changed'): void }>()

const person = ref<Person | null>(null)
const loading = ref(true)
const busy = ref(false)
const error = ref('')
const suspending = ref(false)

async function load() {
  loading.value = true
  try {
    person.value = await getPerson(props.id)
    if (!person.value) error.value = 'That account has been deleted.'
  } catch (e) {
    console.error('Error loading account:', e)
    error.value = adminError(e)
  } finally {
    loading.value = false
  }
}
onMounted(load)

async function act(work: () => Promise<unknown>) {
  busy.value = true
  error.value = ''
  try {
    await work()
    suspending.value = false
    await load()
    emit('changed')
  } catch (e) {
    console.error('admin account:', e)
    error.value = adminError(e)
  } finally {
    busy.value = false
  }
}

const TYPES = { coach: 'Coach', athlete: 'Athlete', follower: 'Follower' }
const PLANS: { value: FreePlan; label: string }[] = [
  { value: 'free', label: 'Free, 3 athletes' },
  { value: 'coach', label: 'Coach, 20 athletes' },
  { value: 'team', label: 'Team, no limit' },
]
const ago = (at: string) => formatDistanceToNow(new Date(at), { addSuffix: true })
const facts = computed(() => {
  const p = person.value
  if (!p) return []
  return [
    { label: 'Email', value: p.email ?? 'None' },
    { label: 'Joined', value: shortDate(p.created_at) },
    { label: 'Last signed in', value: p.last_sign_in_at ? ago(p.last_sign_in_at) : 'Never' },
    ...(p.onboarded ? [] : [{ label: 'Setup', value: 'Not finished' }]),
    { label: 'Posts', value: p.posts },
    ...(p.user_type === 'athlete' ? [{ label: 'Sessions finished', value: p.sessions_done }] : []),
    ...(p.coach ? [
      { label: 'Athletes', value: p.coach.seats === null ? p.coach.athletes : `${p.coach.athletes} of ${p.coach.seats}` },
      { label: 'Store', value: p.coach.can_take_payments ? `${p.coach.offers} on sale` : 'Payouts not set up' },
    ] : []),
    { label: 'Things reported', value: p.times_reported },
  ]
})
</script>

<template>
  <SuspendSheet v-if="suspending && person" :name="person.display_name" :warning="paymentWarning(person)" :busy="busy" :error="error"
    @close="suspending = false; error = ''" @confirm="reason => act(() => suspend(person!.id, reason))" />
  <BottomSheet v-else :title="person?.display_name ?? 'Account'" @close="emit('close')">
    <p v-if="loading && !person" role="status" class="text-sm text-gray-600">Loading…</p>
    <p v-if="error" role="alert" class="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2 mb-4">{{ error }}</p>
    <div v-if="person" class="flex flex-col gap-5">
      <div class="flex items-center gap-3">
        <img :src="person.avatar_url || '/default-avatar.svg'" alt="" class="avatar-lg bg-gray-200" />
        <div class="min-w-0 text-sm text-gray-700">
          <p class="break-words">@{{ person.username }}, {{ TYPES[person.user_type] }}<template v-if="person.is_admin">, admin</template><template v-if="person.is_private">, private account</template></p>
          <p v-if="person.bio" class="text-gray-900 break-words">{{ person.bio }}</p>
        </div>
      </div>

      <div v-if="person.suspension" class="bg-red-50 rounded-xl p-4 flex flex-col gap-2 items-start text-sm text-red-900">
        <p class="font-semibold">Suspended {{ shortDate(person.suspension.created_at) }}</p>
        <p class="break-words">{{ person.suspension.reason }}</p>
        <button type="button" class="btn-secondary min-h-[44px]" :disabled="busy" @click="act(() => unsuspend(person!.id))">Lift suspension</button>
      </div>

      <dl class="divide-y divide-gray-100 text-sm">
        <div v-for="f in facts" :key="f.label" class="flex justify-between gap-4 py-2">
          <dt class="text-gray-600 flex-shrink-0">{{ f.label }}</dt><dd class="text-gray-900 font-medium text-right min-w-0 break-words">{{ f.value }}</dd>
        </div>
      </dl>

      <section v-if="person.coach">
        <h3 class="text-base text-gray-900 mb-1">CoachHub plan</h3>
        <p v-if="person.coach.pays_coachhub" class="text-sm text-gray-700">{{ person.coach.tier === 'team' ? 'Team' : 'Coach' }}, {{ person.coach.status === 'trialing' ? 'on a Stripe trial' : 'paid through Stripe' }}. Change it in Stripe.</p>
        <template v-else>
          <label class="block text-sm text-gray-700" for="free-plan">Give them a plan without charging. It lasts until you change it.</label>
          <select id="free-plan" class="input mt-2" :value="person.coach.tier" :disabled="busy" @change="act(() => setFreePlan(person!.id, ($event.target as HTMLSelectElement).value as FreePlan))">
            <option v-for="p in PLANS" :key="p.value" :value="p.value">{{ p.label }}</option>
          </select>
        </template>
      </section>

      <section v-if="person.history.length">
        <h3 class="text-base text-gray-900 mb-1">History</h3>
        <ul class="divide-y divide-gray-100 text-sm">
          <li v-for="a in person.history" :key="a.id" class="py-2">
            <p class="text-gray-900">{{ actionLabel(a.action, person.username) }}</p>
            <p v-if="a.details" class="text-gray-700 break-words">{{ a.details }}</p>
            <p class="text-gray-600">{{ ago(a.created_at) }}</p>
          </li>
        </ul>
      </section>

      <button v-if="!person.suspension && !person.is_admin" type="button" class="btn min-h-[44px] self-start text-red-700 border border-red-200 hover:bg-red-50" :disabled="busy" @click="suspending = true">Suspend account</button>
    </div>
  </BottomSheet>
</template>
