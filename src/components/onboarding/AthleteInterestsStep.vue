<script setup lang="ts">
import { ref } from 'vue'
import { useAuthStore } from '@/stores/auth'
import InterestPicker from '@/components/social/InterestPicker.vue'
import { saveInterests } from '@/services/social'

const emit = defineEmits<{ (e: 'next'): void }>()
const authStore = useAuthStore()
const chosen = ref<string[]>([])
const saving = ref(false)
const error = ref('')

async function save() {
  if (!authStore.profile) return
  saving.value = true
  error.value = ''
  try {
    await saveInterests(authStore.profile.id, chosen.value)
    emit('next')
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not save your interests'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <form class="flex flex-col gap-5" @submit.prevent="save">
    <div class="flex flex-col gap-1.5">
      <h1 class="font-display text-2xl font-bold text-gray-900">What are you into?</h1>
      <p class="text-sm text-gray-600 leading-relaxed">We'll show you more of it. It doesn't have to be sport, and only you can see this list.</p>
    </div>
    <InterestPicker v-model="chosen" />
    <p v-if="error" role="alert" class="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">{{ error }}</p>
    <button type="submit" :disabled="saving" class="btn-primary min-h-[52px] text-base disabled:opacity-50">{{ saving ? 'Saving…' : 'Continue' }}</button>
  </form>
</template>
