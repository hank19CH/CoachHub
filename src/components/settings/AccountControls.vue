<script setup lang="ts">
/** Settings: leave a coach, read the terms, delete the account. */
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { deleteMyAccount, fetchMyCoaches, leaveCoach, type MyCoach } from '@/services/account'
import { reportError } from '@/utils/errorReporting'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'

const router = useRouter()
const authStore = useAuthStore()
const coaches = ref<MyCoach[]>([])
const leaving = ref<MyCoach | null>(null)
const deleting = ref(false)
const typed = ref('')
const busy = ref(false)
const error = ref('')
const paying = ref(false) // tried to leave a coach they still pay

onMounted(async () => {
  if (!authStore.isAthlete) return
  try {
    coaches.value = await fetchMyCoaches(authStore.user!.id)
  } catch (e) {
    reportError(e, 'AccountControls')
  }
})

async function confirmLeave() {
  const coach = leaving.value!
  busy.value = true
  try {
    await leaveCoach(coach.id)
    coaches.value = coaches.value.filter(c => c.id !== coach.id)
  } catch (e) {
    if (/SUBSCRIPTION_ACTIVE/.test(String((e as Error)?.message))) paying.value = true
    else reportError(e, 'leave coach')
  } finally {
    busy.value = false
    leaving.value = null
  }
}

async function confirmDelete() {
  busy.value = true
  error.value = ''
  try {
    await deleteMyAccount(authStore.user!.id)
    router.push('/login')
  } catch (e) {
    console.error('Delete account failed:', e)
    error.value = /SUBSCRIPTION_ACTIVE/.test(String((e as Error)?.message))
      ? 'You have a running subscription. Cancel it first, so you are not charged again, then delete your account.'
      : 'Your account was not deleted. Check your connection and try again.'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="space-y-4">
    <section v-if="coaches.length" class="card p-4">
      <h2 class="font-semibold text-gray-900 mb-2">{{ coaches.length === 1 ? 'Your coach' : 'Your coaches' }}</h2>
      <div v-for="coach in coaches" :key="coach.id" class="flex items-center justify-between gap-3 py-2">
        <span class="min-w-0 truncate">{{ coach.display_name }}</span>
        <button class="btn-secondary btn-sm flex-shrink-0" @click="leaving = coach">Leave</button>
      </div>
      <router-link to="/settings/sharing" class="block mt-1 text-sm font-medium text-summit-700">Choose what {{ coaches.length === 1 ? 'your coach sees' : 'each coach sees' }}</router-link>
      <p v-if="paying" role="alert" class="mt-2 text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">
        You still pay this coach. <router-link to="/purchases" class="font-semibold underline">Cancel the subscription</router-link> first, so you aren't charged again.
      </p>
    </section>

    <section class="card p-4">
      <h2 class="font-semibold text-gray-900 mb-2">Terms, privacy and your data</h2>
      <router-link to="/terms" class="block p-3 rounded-xl hover:bg-gray-50">Terms of service</router-link>
      <router-link to="/privacy" class="block p-3 rounded-xl hover:bg-gray-50">Privacy</router-link>
      <router-link to="/privacy/health" class="block p-3 rounded-xl hover:bg-gray-50">Health information</router-link>
      <button v-if="!deleting" class="block w-full text-left p-3 rounded-xl text-red-700 hover:bg-red-50" @click="deleting = true">
        Delete my account
      </button>
      <form v-else class="mt-2 p-3 rounded-xl border border-red-200 space-y-3" @submit.prevent="confirmDelete">
        <h3 class="font-semibold text-gray-900">Delete your account for good?</h3>
        <p class="text-sm text-gray-700">
          {{ authStore.isCoach
            ? 'This removes your profile, plans, programs, groups, posts and conversations. Your athletes lose any sessions they have not done yet, and keep the ones they finished.'
            : 'This removes your profile, results, personal bests, check-ins, posts and conversations.' }}
          It can't be undone.
        </p>
        <label class="label" for="confirm-delete">Type DELETE to confirm</label>
        <input id="confirm-delete" v-model="typed" class="input" autocomplete="off" autocapitalize="characters" />
        <p v-if="error" role="alert" class="error-text">{{ error }}</p>
        <div class="flex gap-3">
          <button type="button" class="btn-secondary flex-1" :disabled="busy" @click="deleting = false; typed = ''; error = ''">Keep it</button>
          <button type="submit" class="btn flex-1 bg-red-700 text-white hover:bg-red-800 disabled:opacity-50" :disabled="busy || typed.trim().toUpperCase() !== 'DELETE'">
            {{ busy ? 'Deleting...' : 'Delete' }}
          </button>
        </div>
      </form>
    </section>

    <ConfirmDialog
      :open="!!leaving"
      :title="`Leave ${leaving?.display_name}?`"
      message="They will no longer see your results or anything you shared. Sessions you haven't done yet come off your schedule. Everything you finished stays with you."
      confirm-text="Leave"
      :loading="busy"
      @confirm="confirmLeave"
      @cancel="leaving = null"
    />
  </div>
</template>
