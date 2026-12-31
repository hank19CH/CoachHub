<script setup lang="ts">
/** Last step before Stripe: what you get, when you pay, and the one thing the coach needs from you. */
import { computed, ref } from 'vue'
import BottomSheet from '@/components/ui/BottomSheet.vue'
import CoachNotesNotice from '@/components/ui/CoachNotesNotice.vue'
import { formatMoney, isRecurring, startCheckout, startWeeks, storeError, type PublicProduct } from '@/services/store'

const props = defineProps<{ product: PublicProduct; username: string; coachName: string }>()
const emit = defineEmits<{ (e: 'close'): void }>()

const weeks = startWeeks()
const startDate = ref(weeks.find(w => !w.label.startsWith('This week'))?.value ?? weeks[0]!.value)
const answer = ref('')
const busy = ref(false)
const error = ref('')

const price = computed(() => formatMoney(props.product.price_cents, props.product.currency))
const terms = computed(() => isRecurring(props.product.kind)
  ? `${price.value} today, then ${price.value} every ${props.product.billing_interval} until you cancel. Cancel in Purchases and you keep access to the end of the time you’ve paid for.`
  : `One payment of ${price.value}.`)
const next = computed(() => ({
  program: `${props.product.sessions} sessions go on your training calendar straight away.${props.product.joins_roster ? ` You also join ${props.coachName}’s roster, and they’ll see your results in the sessions they set. You choose what else to share.` : ''}`,
  service: `${props.coachName} gets your order straight away${props.product.turnaround_days ? ` and aims to finish within ${props.product.turnaround_days} days` : ''}. You can message each other here.`,
  coaching: `You join ${props.coachName}’s roster, and they write your training. They’ll see your results in it. You choose what else to share.`,
  squad: `You join the squad, and its sessions go on your calendar. ${props.coachName} will see your results in them. You choose what else to share.`,
}[props.product.kind]))

async function pay() {
  busy.value = true
  error.value = ''
  try {
    window.location.href = await startCheckout(props.product.id, props.username, {
      ...(props.product.kind === 'program' ? { startDate: startDate.value } : {}),
      ...(props.product.kind === 'service' && answer.value.trim() ? { answer: answer.value.trim() } : {}),
    })
  } catch (e) {
    error.value = storeError(e, 'Checkout didn’t open. Try again.')
    busy.value = false
  }
}
</script>

<template>
  <BottomSheet :title="product.title" @close="emit('close')">
    <form class="flex flex-col gap-4" @submit.prevent="pay">
      <p class="text-sm text-gray-700">{{ next }}</p>
      <CoachNotesNotice v-if="isRecurring(product.kind) || product.joins_roster" :coach-name="coachName" />
      <div v-if="product.kind === 'program'">
        <label class="label" for="buy-start">Start the week of</label>
        <select id="buy-start" v-model="startDate" class="input">
          <option v-for="w in weeks" :key="w.value" :value="w.value">{{ w.label }}</option>
        </select>
      </div>
      <div v-if="product.kind === 'service'">
        <label class="label" for="buy-answer">{{ product.buyer_question || `Anything ${coachName} should know? (optional)` }}</label>
        <textarea id="buy-answer" v-model="answer" rows="4" maxlength="2000" :required="!!product.buyer_question" class="input"></textarea>
        <p class="mt-1 text-xs text-gray-600">You can send photos and videos by message after you buy.</p>
      </div>
      <p class="text-sm text-gray-900 bg-gray-50 rounded-xl px-4 py-3">{{ terms }}</p>
      <p v-if="error" role="alert" class="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">{{ error }}</p>
      <button type="submit" class="btn-primary min-h-[48px]" :disabled="busy">{{ busy ? 'Opening checkout…' : 'Continue to payment' }}</button>
      <p class="text-xs text-gray-600 text-center">You pay {{ coachName }} directly. Stripe handles the payment, and we never see your card.</p>
    </form>
  </BottomSheet>
</template>
