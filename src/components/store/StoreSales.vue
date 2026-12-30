<script setup lang="ts">
/** Money in, who is paying now, and every payment with its refund button. */
import { computed, ref } from 'vue'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import {
  cancelSubscription, formatMoney, monthlyRecurring, orderStatus, priceLabel, refundPayment, shortDate, storeError, sumPayments, type PaymentRow, type SaleRow,
} from '@/services/store'

const props = defineProps<{ payments: PaymentRow[]; clients: SaleRow[] }>()
const emit = defineEmits<{ (e: 'changed'): void; (e: 'message', userId: string): void }>()

const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1)
const period = ref<'month' | 'all'>('month')
const totals = computed(() => sumPayments(props.payments, period.value === 'month' ? monthStart : undefined))
const recurring = computed(() => monthlyRecurring(props.clients))
const PAGE = 20
const shown = ref(PAGE)

const asking = ref<{ kind: 'refund'; row: PaymentRow } | { kind: 'cancel'; row: SaleRow } | null>(null)
const busy = ref(false)
const error = ref('')
const question = computed(() => {
  const a = asking.value
  if (!a) return { title: '', message: '', confirm: '' }
  const who = a.row.buyer?.display_name ?? 'this buyer'
  if (a.kind === 'cancel') {
    return {
      title: `End ${who}’s subscription?`, confirm: 'End it',
      message: a.row.status === 'past_due' ? 'Their last payment failed, so it ends now.' : `They keep access until ${a.row.current_period_end ? shortDate(a.row.current_period_end) : 'the end of the period'} and won’t be charged again.`,
    }
  }
  const left = formatMoney(a.row.amount_cents - a.row.refunded_cents, a.row.currency)
  const after = a.row.order?.kind === 'program' ? ' Sessions they haven’t done come off their calendar.'
    : a.row.order?.kind === 'service' ? ' The job comes off your list.' : ' Their subscription carries on unless you end it too.'
  return { title: `Refund ${left} to ${who}?`, confirm: 'Refund', message: `It comes out of your Stripe balance, and CoachHub gives back its share.${after}` }
})

async function confirm() {
  const a = asking.value!
  busy.value = true
  error.value = ''
  try {
    await (a.kind === 'refund' ? refundPayment(a.row.id) : cancelSubscription(a.row.id))
    emit('changed')
  } catch (e) {
    error.value = storeError(e, a.kind === 'refund' ? 'The refund didn’t go through. Try again.' : 'The subscription wasn’t ended. Try again.')
  } finally {
    busy.value = false
    asking.value = null
  }
}
</script>

<template>
  <section aria-labelledby="money-h" class="bg-white rounded-2xl border border-gray-200 p-5 flex flex-col gap-4">
    <div class="flex items-center justify-between gap-3">
      <h2 id="money-h" class="font-display text-lg font-semibold text-gray-900">Sales</h2>
      <div v-if="payments.length" class="flex rounded-xl bg-gray-100 p-1" role="group" aria-label="Period">
        <button v-for="[value, label] in ([['month', 'This month'], ['all', 'All time']] as const)" :key="value" type="button" :aria-pressed="period === value"
          :class="['px-3 min-h-[36px] rounded-lg text-sm font-semibold', period === value ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600']" @click="period = value">{{ label }}</button>
      </div>
    </div>
    <p v-if="error" role="alert" class="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">{{ error }}</p>
    <p v-if="!payments.length" class="text-sm text-gray-700">No sales yet. Share your page to get the first one.</p>
    <template v-else>
      <p v-if="!totals.length" class="text-sm text-gray-700">Nothing yet this month.</p>
      <dl v-for="t in totals" :key="t.currency" class="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-3">
        <div><dt class="text-sm text-gray-600">You keep</dt><dd class="text-xl font-bold text-gray-900">{{ formatMoney(t.net, t.currency) }}</dd></div>
        <div><dt class="text-sm text-gray-600">Paid</dt><dd class="text-xl font-semibold text-gray-900">{{ formatMoney(t.gross, t.currency) }}</dd></div>
        <div><dt class="text-sm text-gray-600">CoachHub’s share</dt><dd class="text-xl font-semibold text-gray-900">{{ formatMoney(t.fee, t.currency) }}</dd></div>
        <div><dt class="text-sm text-gray-600">Refunded</dt><dd class="text-xl font-semibold text-gray-900">{{ formatMoney(t.refunded, t.currency) }}</dd></div>
      </dl>
      <p class="text-sm text-gray-600">Stripe’s card fee comes out of what you keep. Stripe shows it with your payouts.</p>
    </template>

    <template v-if="clients.length">
      <div class="border-t border-gray-100 pt-4">
        <h3 class="font-semibold text-gray-900">{{ clients.length }} active client{{ clients.length === 1 ? '' : 's' }}</h3>
        <p v-if="recurring.length" class="text-sm text-gray-600">About {{ recurring.map(r => formatMoney(r.cents, r.currency)).join(' + ') }} a month in subscriptions, before fees.</p>
      </div>
      <ul class="divide-y divide-gray-100 -mt-2">
        <li v-for="c in clients" :key="c.id" class="py-3 flex flex-wrap items-center justify-between gap-2">
          <div class="min-w-0">
            <p class="text-sm font-semibold text-gray-900 truncate">{{ c.buyer?.display_name ?? 'A client' }}</p>
            <p class="text-sm text-gray-600">{{ c.title }}, {{ priceLabel({ price_cents: c.amount_cents, currency: c.currency, billing_interval: c.billing_interval }) }}<template v-if="c.current_period_end">. {{ c.cancel_at_period_end ? 'Ends' : c.status === 'past_due' ? 'Was due' : 'Renews' }} {{ shortDate(c.current_period_end) }}</template></p>
          </div>
          <div class="flex items-center gap-1">
            <span :class="['text-xs font-semibold rounded-full px-2.5 py-1', orderStatus(c).tone]">{{ orderStatus(c).label }}</span>
            <button type="button" class="min-h-[44px] px-3 text-sm font-semibold text-summit-800" @click="emit('message', c.buyer_id)">Message</button>
            <button v-if="!c.cancel_at_period_end" type="button" class="min-h-[44px] px-3 text-sm font-semibold text-red-700" @click="asking = { kind: 'cancel', row: c }">End</button>
          </div>
        </li>
      </ul>
    </template>

    <template v-if="payments.length">
      <h3 class="font-semibold text-gray-900 border-t border-gray-100 pt-4">Payments</h3>
      <ul class="divide-y divide-gray-100 -mt-2">
        <li v-for="x in payments.slice(0, shown)" :key="x.id" class="py-3 flex items-center justify-between gap-3">
          <div class="min-w-0">
            <p class="text-sm font-semibold text-gray-900 truncate">{{ x.buyer?.display_name ?? 'A buyer' }}</p>
            <p class="text-sm text-gray-600 truncate">{{ x.order?.title }}, {{ shortDate(x.paid_at) }}</p>
          </div>
          <div class="flex items-center gap-1 flex-shrink-0">
            <span class="text-sm font-semibold text-gray-900 text-right">{{ formatMoney(x.amount_cents, x.currency) }}<span v-if="x.refunded_cents" class="block text-xs font-normal text-gray-600">{{ x.refunded_cents >= x.amount_cents ? 'Refunded' : `${formatMoney(x.refunded_cents, x.currency)} refunded` }}</span></span>
            <button v-if="x.refunded_cents < x.amount_cents && x.stripe_payment_intent_id" type="button" class="min-h-[44px] px-3 text-sm font-semibold text-red-700" @click="asking = { kind: 'refund', row: x }">Refund</button>
          </div>
        </li>
      </ul>
      <button v-if="payments.length > shown" type="button" class="btn-secondary min-h-[44px] text-sm self-start" @click="shown += PAGE">Show more</button>
    </template>

    <ConfirmDialog :open="!!asking" :title="question.title" :message="question.message" :confirm-text="question.confirm" cancel-text="Go back" :loading="busy" @confirm="confirm" @cancel="asking = null" />
  </section>
</template>
