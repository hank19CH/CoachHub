<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import PageHeader from '@/components/ui/PageHeader.vue'
import ErrorState from '@/components/ui/ErrorState.vue'
import InterestPicker from '@/components/social/InterestPicker.vue'
import { getInterests, saveInterests } from '@/services/social'
import { reportActionError } from '@/utils/errorReporting'

const router = useRouter()
const authStore = useAuthStore()
const chosen = ref<string[]>([])
const loading = ref(true)
const failed = ref(false)
const saving = ref(false)

async function load() {
  if (!authStore.user) return
  loading.value = true
  failed.value = false
  try {
    chosen.value = await getInterests(authStore.user.id)
  } catch (e) {
    console.error('Error loading interests:', e)
    failed.value = true
  } finally {
    loading.value = false
  }
}

async function save() {
  if (!authStore.user) return
  saving.value = true
  try {
    await saveInterests(authStore.user.id, chosen.value)
    router.back()
  } catch (e) {
    reportActionError(e, 'save interests')
  } finally {
    saving.value = false
  }
}

onMounted(load)
</script>

<template>
  <div class="pb-24">
    <PageHeader title="Your interests" show-back sticky-offset="top-14" />
    <p v-if="loading" class="p-6 text-center text-sm text-gray-500">Loading…</p>
    <ErrorState v-else-if="failed" message="Couldn't load your interests" @retry="load" />
    <form v-else class="p-4 space-y-6" @submit.prevent="save">
      <p class="text-sm text-gray-600">You'll see more of these in For You and Explore. Only you can see this list.</p>
      <InterestPicker v-model="chosen" />
      <button type="submit" class="btn-primary w-full min-h-[48px]" :disabled="saving">{{ saving ? 'Saving…' : 'Save' }}</button>
    </form>
  </div>
</template>
