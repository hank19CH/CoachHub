<script setup lang="ts">
/** A coach's invite link: signed out, it leads to sign-up or sign-in; a signed-in athlete accepts it here. */
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { acceptInviteCode, lookupInviteCode } from '@/services/athletes'
import { fetchMyCoaches } from '@/services/account'
import { fetchCoachProfile } from '@/services/invites'
import CoachNotesNotice from '@/components/ui/CoachNotesNotice.vue'

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()
const code = route.params.code as string

const coach = ref<Awaited<ReturnType<typeof fetchCoachProfile>> | null>(null)
const connected = ref(false)
const loading = ref(true)
const busy = ref(false)
const error = ref('')

/** Someone signed in as a coach or follower can't accept: one login has one role */
const wrongRole = computed(() => authStore.isAuthenticated && !!authStore.profile && !authStore.isAthlete)

onMounted(async () => {
  try {
    const invite = await lookupInviteCode(code)
    if (!invite) return
    coach.value = await fetchCoachProfile(invite.coach_id)
    if (authStore.isAthlete) {
      connected.value = (await fetchMyCoaches(authStore.user!.id)).some(c => c.id === invite.coach_id)
    }
  } catch (e) {
    console.error('Invite could not be loaded:', e)
  } finally {
    loading.value = false
  }
})

/** Sign-up, sign-in and onboarding pick the code up from here */
function continueTo(name: 'signup' | 'login' | 'onboarding') {
  try { sessionStorage.setItem('pending_invite_code', code) } catch { /* sign-up also reads the address */ }
  router.push(name === 'signup' ? { name, query: { invite: code } } : { name })
}

async function accept() {
  if (!authStore.isAthlete) return continueTo('onboarding')
  busy.value = true
  error.value = ''
  try {
    await acceptInviteCode(code, authStore.user!.id)
    router.push('/athlete/hub')
  } catch (e) {
    error.value = (e as Error)?.message === 'SEAT_LIMIT_REACHED'
      ? 'This coach has no free places right now. Ask them to make room, then open this link again.'
      : 'You could not be connected. Check your connection and try again.'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="bg-white rounded-2xl shadow-elevated p-6 text-center">
    <p v-if="loading" class="text-gray-600 py-6">Loading the invite...</p>

    <template v-else-if="!coach">
      <h2 class="font-display text-2xl font-bold text-gray-900">This invite can't be opened</h2>
      <p class="mt-2 text-gray-700">It may have expired or been typed wrong. Ask your coach for a new link.</p>
      <router-link to="/" class="btn-secondary mt-5">Go to the start page</router-link>
    </template>

    <template v-else>
      <img :src="coach.avatar_url || '/default-avatar.svg'" alt="" class="w-20 h-20 rounded-full mx-auto object-cover" />
      <h2 class="mt-3 font-display text-2xl font-bold text-gray-900">{{ coach.display_name }} invited you to train with them</h2>
      <p v-if="coach.bio" class="mt-2 text-gray-700">{{ coach.bio }}</p>

      <div v-if="connected" class="mt-5 space-y-3">
        <p class="text-gray-700">You're already connected.</p>
        <router-link to="/athlete/hub" class="btn-primary w-full">Go to your training</router-link>
      </div>
      <div v-else-if="wrongRole" class="mt-5 space-y-3">
        <p class="text-gray-700">You're signed in with an account that isn't an athlete's. Sign out, then open this link again to join as an athlete.</p>
        <router-link to="/settings" class="btn-secondary w-full">Go to Settings</router-link>
      </div>
      <div v-else class="mt-5 space-y-3">
        <p class="text-sm text-gray-600">They will see the sessions they set for you and your results in them. Anything else is shared only if you say yes. You can leave at any time.</p>
        <CoachNotesNotice :coach-name="coach.display_name" />
        <p v-if="error" role="alert" class="error-text">{{ error }}</p>
        <button v-if="authStore.isAuthenticated" class="btn-primary w-full" :disabled="busy" @click="accept">{{ busy ? 'Connecting...' : 'Accept' }}</button>
        <template v-else>
          <button class="btn-primary w-full" @click="continueTo('signup')">Create an account</button>
          <button class="btn-secondary w-full" @click="continueTo('login')">I have an account</button>
        </template>
      </div>
    </template>
  </div>
</template>
