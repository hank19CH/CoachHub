<script setup lang="ts">
/**
 * Where someone lives and whether they are 18. Asked of accounts that haven't said, once a year, and when they
 * change where they live in Settings. An account in a state we don't serve, or of someone under 18, is locked,
 * and this page is all it can open: cancel, delete, or correct a wrong answer.
 */
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from '@/stores/auth'
import { fetchRunningSubscriptions, setEligibility, type AgeAnswer, type RunningSubscriptions } from '@/services/eligibility'
import { cancelSubscription, shortDate } from '@/services/store'
import { createPortalSession } from '@/services/billing'
import RegionSelect from '@/components/auth/RegionSelect.vue'
import AgeSelect from '@/components/auth/AgeSelect.vue'
import DeleteAccount from '@/components/settings/DeleteAccount.vue'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()

const region = ref(authStore.eligibility?.region ?? '')
const regionBlocked = ref(false)
const saved = authStore.eligibility?.adult
const age = ref<AgeAnswer>(saved ? 'adult' : saved === false ? 'under' : '')
const correcting = ref(false)
const confirming = ref(false)
const refused = ref(false)
const busy = ref(false)
const error = ref('')
const subscriptions = ref<RunningSubscriptions | null>(null)

const locked = computed(() => authStore.eligibility?.status === 'blocked')
const underage = computed(() => authStore.eligibility?.adult === false)
const changing = computed(() => authStore.eligibility?.status === 'ok')
const hasProfile = computed(() => !!authStore.eligibility?.user_type)
const isCoach = computed(() => authStore.eligibility?.user_type === 'coach')

async function loadSubscriptions() {
  try {
    subscriptions.value = await fetchRunningSubscriptions()
  } catch (e) {
    console.error('Error loading subscriptions:', e)
    error.value = 'Your subscriptions didn’t load. Reload the page to see them.'
  }
}
watch(locked, now => { if (now) loadSubscriptions() }, { immediate: true })

function submit() {
  if ((regionBlocked.value || age.value === 'under') && hasProfile.value) confirming.value = true
  else save()
}

async function save() {
  busy.value = true
  error.value = ''
  try {
    const result = await setEligibility(region.value, age.value === 'adult')
    if (result === 'refused') {
      refused.value = true
      await supabase.auth.signOut({ scope: 'local' }) // the sign-in no longer exists
      return
    }
    await authStore.fetchProfile()
    correcting.value = false
    if (result === 'ok') {
      let invited = false
      try { invited = !!sessionStorage.getItem('pending_invite_code') } catch { /* storage unavailable */ }
      // Onboarding also accepts a waiting invite for people who are already set up
      router.replace(invited ? '/onboarding' : (route.query.redirect as string) || (changing.value ? '/settings' : '/'))
    }
  } catch (e) {
    console.error('Error saving where you live and your age:', e)
    error.value = 'Your answer was not saved. Check your connection and try again.'
  } finally {
    busy.value = false
    confirming.value = false
  }
}

async function cancel(orderId: string) {
  busy.value = true
  error.value = ''
  try {
    await cancelSubscription(orderId)
    await loadSubscriptions()
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}

async function openPlan() {
  busy.value = true
  error.value = ''
  const result = await createPortalSession({ returnUrl: window.location.href })
  if ('url' in result) window.location.assign(result.url)
  else {
    error.value = 'The billing page didn’t open. Try again in a moment.'
    busy.value = false
  }
}

async function signOut() {
  await authStore.signOut()
  router.push('/login')
}
</script>

<template>
  <div class="bg-white rounded-2xl shadow-elevated p-6">
    <template v-if="refused">
      <h2 class="font-display text-2xl font-bold text-gray-900">You can't use CoachHub</h2>
      <p class="mt-2 text-gray-700">{{ age === 'under' ? 'You need to be 18 or over.' : 'It isn’t available where you live.' }} No account was made and nothing you entered was kept.</p>
      <router-link to="/login" class="btn-secondary w-full mt-5">Back to the start</router-link>
    </template>

    <template v-else-if="locked && !correcting">
      <h2 class="font-display text-2xl font-bold text-gray-900">Your account is locked</h2>
      <p class="mt-2 text-gray-700">
        {{ underage ? 'You need to be 18 or over to use CoachHub.' : 'CoachHub isn’t available to people who live in your state.' }} Your profile is hidden,
        {{ isCoach ? 'you can’t coach here,' : 'coaches can’t see your training,' }} and nothing new is saved.
      </p>
      <p class="mt-2 text-gray-700">Please delete your account. We may delete it for you 30 days after it was locked.</p>

      <div v-if="subscriptions?.orders.length || subscriptions?.plan" class="mt-5 rounded-xl border border-gray-200 p-4">
        <h3 class="font-semibold text-gray-900">Cancel these first</h3>
        <p class="text-sm text-gray-600">You can delete your account once they have ended.</p>
        <ul class="mt-2 divide-y divide-gray-100">
          <li v-for="o in subscriptions.orders" :key="o.id" class="flex items-center justify-between gap-3 py-2 text-sm">
            <span class="min-w-0">
              <span class="block text-gray-900 break-words">{{ o.title }}</span>
              <span class="text-gray-600">{{ o.ends_at ? `Ends ${shortDate(o.ends_at)}` : o.selling ? 'Someone pays you for this' : 'You pay for this' }}</span>
            </span>
            <button v-if="!o.ends_at" class="btn-secondary btn-sm flex-shrink-0" :disabled="busy" @click="cancel(o.id)">Cancel</button>
          </li>
          <li v-if="subscriptions.plan" class="flex items-center justify-between gap-3 py-2 text-sm">
            <span class="text-gray-900">Your CoachHub coach plan</span>
            <button class="btn-secondary btn-sm flex-shrink-0" :disabled="busy" @click="openPlan">Open billing</button>
          </li>
        </ul>
      </div>
      <p v-if="error" role="alert" class="error-text">{{ error }}</p>

      <div class="mt-5"><DeleteAccount :is-coach="isCoach" /></div>
      <button class="block w-full text-left p-3 rounded-xl hover:bg-gray-50" @click="correcting = true">I gave a wrong answer</button>
      <button class="block w-full text-left p-3 rounded-xl hover:bg-gray-50" @click="signOut">Sign out</button>
    </template>

    <form v-else class="space-y-4" @submit.prevent="submit">
      <div>
        <h2 class="font-display text-2xl font-bold text-gray-900">{{ changing ? 'Where you live' : correcting ? 'Your answers' : 'Two questions first' }}</h2>
        <p class="mt-1 text-gray-700">CoachHub is for adults and isn't available in every US state, so we ask everyone, once a year.</p>
      </div>
      <RegionSelect v-model="region" v-model:blocked="regionBlocked" :existing="hasProfile" />
      <AgeSelect v-if="!changing" v-model="age" :existing="hasProfile" />
      <p v-if="error" role="alert" class="error-text">{{ error }}</p>
      <button type="submit" class="btn-primary w-full" :disabled="!region || !age || busy">{{ busy ? 'Saving...' : 'Save' }}</button>
      <button v-if="correcting" type="button" class="btn-secondary w-full" @click="correcting = false">Back</button>
      <router-link v-else-if="changing" to="/settings" class="btn-secondary w-full">Back</router-link>
      <button v-else type="button" class="w-full text-sm text-gray-600 min-h-[44px]" @click="signOut">Sign out</button>
    </form>

    <ConfirmDialog
      :open="confirming"
      title="This locks your account"
      :message="`${age === 'under' ? 'You need to be 18 or over to use CoachHub.' : 'CoachHub isn\'t available to people who live there.'} Your profile is hidden straight away and ${isCoach ? 'your athletes are told your account is closed' : 'your coaches are told your account is closed and lose access to your results'}. You can then cancel subscriptions and delete the account.`"
      :confirm-text="age === 'under' ? 'Yes, I am under 18' : 'Yes, I live there'"
      :loading="busy"
      @confirm="save"
      @cancel="confirming = false"
    />
  </div>
</template>
