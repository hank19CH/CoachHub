<script setup lang="ts">
/** Delete the account for good, after typing DELETE. */
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { deleteMyAccount } from '@/services/account'

defineProps<{ isCoach: boolean }>()
const router = useRouter()
const authStore = useAuthStore()
const deleting = ref(false)
const typed = ref('')
const busy = ref(false)
const error = ref('')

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
  <button v-if="!deleting" class="block w-full text-left p-3 rounded-xl text-red-700 hover:bg-red-50" @click="deleting = true">
    Delete my account
  </button>
  <form v-else class="mt-2 p-3 rounded-xl border border-red-200 space-y-3" @submit.prevent="confirmDelete">
    <h3 class="font-semibold text-gray-900">Delete your account for good?</h3>
    <p class="text-sm text-gray-700">
      {{ isCoach
        ? 'This removes your profile, plans, programs, groups, notebook, posts and conversations. Your athletes lose any sessions they have not done yet, and keep the ones they finished and any training notes you wrote, without your name.'
        : 'This removes your profile, results, personal bests, check-ins, documents, training notes, posts and conversations.' }}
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
</template>
