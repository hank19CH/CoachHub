<script setup lang="ts">
import { ref } from 'vue'
import { sendPasswordReset } from '@/services/account'

const email = ref('')
const sent = ref(false)
const busy = ref(false)
const error = ref('')

async function send() {
  busy.value = true
  error.value = ''
  try {
    await sendPasswordReset(email.value.trim())
    sent.value = true
  } catch (e) {
    error.value = /rate limit/i.test(String((e as Error)?.message))
      ? 'Too many emails were sent just now. Wait an hour and try again.'
      : 'The email could not be sent. Check your connection and try again.'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="bg-white rounded-2xl shadow-elevated p-6">
    <h2 class="font-display text-2xl font-bold text-gray-900 mb-2">Reset your password</h2>
    <p v-if="sent" role="status" class="text-gray-700">
      If {{ email }} has an account, a link to choose a new password is on its way. Check your spam folder too.
    </p>
    <form v-else class="space-y-4" @submit.prevent="send">
      <p class="text-gray-700">Enter your email and we'll send you a link to choose a new one.</p>
      <p v-if="error" role="alert" class="error-text">{{ error }}</p>
      <div>
        <label for="reset-email" class="label">Email</label>
        <input id="reset-email" v-model="email" type="email" autocomplete="email" required class="input" />
      </div>
      <button type="submit" class="btn-primary w-full" :disabled="busy">{{ busy ? 'Sending...' : 'Send the link' }}</button>
    </form>
    <router-link to="/login" class="block mt-4 text-center text-sm font-medium text-summit-700">Back to sign in</router-link>
  </div>
</template>
