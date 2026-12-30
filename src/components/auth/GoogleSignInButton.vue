<script setup lang="ts">
import { ref } from 'vue'
import { useAuthStore } from '@/stores/auth'

withDefaults(defineProps<{ label?: string }>(), { label: 'Continue with Google' })

// Google sign-in is off in the live project. Turn it on in Supabase, then set this to show the button.
const enabled = import.meta.env.VITE_GOOGLE_SIGN_IN === 'true'

const authStore = useAuthStore()
const busy = ref(false)
const error = ref('')

// Google returns to /onboarding: new users choose a role there, everyone else is sent straight on.
async function go() {
  busy.value = true
  error.value = ''
  const result = await authStore.signInWithGoogle('/onboarding')
  if (!result.success) {
    error.value = 'Google sign-in is not available right now. Please use email instead.'
    busy.value = false
  }
}
</script>

<template>
  <div v-if="enabled" class="flex flex-col gap-4">
    <button
      type="button"
      :disabled="busy"
      class="w-full min-h-[48px] flex items-center justify-center gap-3 rounded-xl border border-gray-300 bg-white font-semibold text-gray-800 hover:bg-gray-50 disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-summit-500"
      @click="go"
    >
      <svg class="w-5 h-5" viewBox="0 0 48 48" aria-hidden="true">
        <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.3-.4-3.5z" />
        <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
        <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
        <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.3-.4-3.5z" />
      </svg>
      {{ busy ? 'Opening Google…' : label }}
    </button>
    <p v-if="error" role="alert" class="text-sm text-red-700 text-center">{{ error }}</p>
    <div class="flex items-center gap-3 text-sm text-gray-500" aria-hidden="true">
      <span class="flex-1 h-px bg-gray-200"></span>or<span class="flex-1 h-px bg-gray-200"></span>
    </div>
  </div>
</template>
