<script setup lang="ts">
/** Opened from a reset email (which signs the person in) or from Settings by someone signed in. */
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { setPassword } from '@/services/account'

const router = useRouter()
const authStore = useAuthStore()
const password = ref('')
const busy = ref(false)
const done = ref(false)
const error = ref('')

async function save() {
  busy.value = true
  error.value = ''
  try {
    await setPassword(password.value)
    done.value = true
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'The password could not be saved. Try again.'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="bg-white rounded-2xl shadow-elevated p-6">
    <template v-if="!authStore.isAuthenticated">
      <h2 class="font-display text-2xl font-bold text-gray-900 mb-2">This link no longer works</h2>
      <p class="text-gray-700">Reset links work once and expire after a while.</p>
      <router-link to="/forgot-password" class="btn-primary w-full mt-4">Send a new link</router-link>
    </template>
    <template v-else-if="done">
      <h2 class="font-display text-2xl font-bold text-gray-900 mb-2">Password changed</h2>
      <button class="btn-primary w-full mt-4" @click="router.push('/')">Continue</button>
    </template>
    <form v-else class="space-y-4" @submit.prevent="save">
      <h2 class="font-display text-2xl font-bold text-gray-900">Choose a new password</h2>
      <p v-if="error" role="alert" class="error-text">{{ error }}</p>
      <div>
        <label for="new-password" class="label">New password</label>
        <input id="new-password" v-model="password" type="password" autocomplete="new-password" minlength="8" required class="input" />
        <p class="helper-text">At least 8 characters.</p>
      </div>
      <button type="submit" class="btn-primary w-full" :disabled="busy">{{ busy ? 'Saving...' : 'Save password' }}</button>
      <router-link to="/" class="block text-center text-sm font-medium text-summit-700">Not now</router-link>
    </form>
  </div>
</template>
