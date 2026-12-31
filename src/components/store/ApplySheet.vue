<script setup lang="ts">
import { ref } from 'vue'
import BottomSheet from '@/components/ui/BottomSheet.vue'
import CoachNotesNotice from '@/components/ui/CoachNotesNotice.vue'
import { applyToCoach, storeError } from '@/services/store'

/** product: null for coaching in general */
const props = defineProps<{ coachId: string; coachName: string; product: { id: string; title: string } | null }>()
const emit = defineEmits<{ (e: 'close'): void; (e: 'sent'): void }>()

const message = ref('')
const busy = ref(false)
const error = ref('')

async function send() {
  busy.value = true
  error.value = ''
  try {
    await applyToCoach(props.coachId, props.product?.id ?? null, message.value.trim())
    emit('sent')
  } catch (e) {
    error.value = storeError(e, 'Your application wasn’t sent. Try again.')
    busy.value = false
  }
}
</script>

<template>
  <BottomSheet :title="`Apply to ${coachName}`" @close="emit('close')">
    <form class="flex flex-col gap-4" @submit.prevent="send">
      <p class="text-sm text-gray-700">
        {{ product
          ? `For ${product.title}. If ${coachName} accepts, you come back here to pay and start. Applying is free.`
          : `If ${coachName} accepts, you join their roster, and they can see the sessions they set for you. You choose what else to share. Applying is free.` }}
      </p>
      <!-- With a product, joining happens at payment, and BuySheet says it there -->
      <CoachNotesNotice v-if="!product" :coach-name="coachName" />
      <div>
        <label class="label" for="apply-message">Tell them about you</label>
        <textarea id="apply-message" v-model="message" rows="6" maxlength="2000" required class="input" placeholder="Your goal, your training now, and how many days a week you can train"></textarea>
        <p class="helper-text">Leave out injuries and health details. You can share those once they are your coach.</p>
      </div>
      <p v-if="error" role="alert" class="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">{{ error }}</p>
      <button type="submit" class="btn-primary min-h-[48px]" :disabled="busy || !message.trim()">{{ busy ? 'Sending…' : 'Send application' }}</button>
    </form>
  </BottomSheet>
</template>
