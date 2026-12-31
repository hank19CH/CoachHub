<script setup lang="ts">
/** Send the welcome package by hand: to athletes who joined before it existed, or again after a change. */
import { onMounted, ref } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { fetchPackage, sendWelcome, welcomeSentAt } from '@/services/welcome'
import { shareDay } from '@/services/sharing'
import { reportError } from '@/utils/errorReporting'

const props = defineProps<{ athleteId: string; name: string }>()
const sentAt = ref<string | null>(null)
const hasPackage = ref(false)
const loaded = ref(false)
const busy = ref(false)
const error = ref('')

onMounted(async () => {
  try {
    const [pack, sent] = await Promise.all([fetchPackage(useAuthStore().user!.id), welcomeSentAt(props.athleteId)])
    hasPackage.value = !!pack
    sentAt.value = sent
    loaded.value = true
  } catch (e) {
    reportError(e, 'SendWelcome')
  }
})

async function send() {
  busy.value = true
  error.value = ''
  try {
    await sendWelcome(props.athleteId)
    sentAt.value = await welcomeSentAt(props.athleteId)
  } catch (e) {
    if ((e as { message?: string }).message?.includes('PAUSED')) error.value = `${props.name} has paused new requests, so it wasn't sent.`
    else {
      reportError(e, 'SendWelcome')
      error.value = 'It was not sent. Try again.'
    }
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section v-if="loaded" class="card p-4">
    <div class="flex items-center justify-between gap-3">
      <div class="min-w-0">
        <h2 class="font-semibold text-gray-900">Welcome package</h2>
        <p class="text-sm text-gray-600">{{ sentAt ? `Sent ${shareDay(sentAt)}` : hasPackage ? 'Not sent' : 'You haven’t written one yet' }}</p>
      </div>
      <button v-if="hasPackage" class="btn-secondary btn-sm flex-shrink-0" :disabled="busy" @click="send">{{ busy ? 'Sending...' : sentAt ? 'Send again' : 'Send' }}</button>
      <router-link v-else to="/coach/welcome" class="btn-secondary btn-sm flex-shrink-0">Write it</router-link>
    </div>
    <p v-if="error" role="alert" class="mt-2 text-sm text-red-700">{{ error }}</p>
  </section>
</template>
