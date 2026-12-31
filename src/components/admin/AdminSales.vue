<script setup lang="ts">
/** Money through coaches' stores, and CoachHub's share of it. Refunds stay with the coach, in their Store. */
import { computed, onMounted, ref, watch } from 'vue'
import ErrorState from '@/components/ui/ErrorState.vue'
import { getSales, type AdminPayment, type Sales } from '@/services/admin'
import { formatMoney, shortDate } from '@/services/store'

const period = ref<'month' | 'all'>('month')
const sales = ref<Sales | null>(null)
const items = ref<AdminPayment[]>([])
const loading = ref(true)
const failed = ref(false)

let latest = 0
async function load(more = false) {
  const mine = ++latest
  loading.value = true
  failed.value = false
  const now = new Date()
  try {
    const page = await getSales(period.value === 'month' ? new Date(now.getFullYear(), now.getMonth(), 1) : null, more ? items.value.length : 0)
    if (mine !== latest) return
    sales.value = page
    items.value = more ? [...items.value, ...page.items] : page.items
  } catch (e) {
    console.error('Error loading sales:', e)
    if (mine === latest) failed.value = true
  } finally {
    if (mine === latest) loading.value = false
  }
}
onMounted(load)
watch(period, () => load())

const counts = computed(() => sales.value ? [
  { label: 'Running subscriptions to coaches', value: sales.value.subscriptions },
  { label: 'Subscriptions with a failed payment', value: sales.value.behind },
  { label: 'Coaches paying for CoachHub', value: sales.value.paying_coaches },
  { label: 'Coaches on a trial', value: sales.value.trial_coaches },
  { label: 'Coaches with a free plan from you', value: sales.value.free_plan_coaches },
] : [])
</script>

<template>
  <ErrorState v-if="failed" message="Sales didn’t load." @retry="load()" />
  <p v-else-if="!sales" role="status" class="text-sm text-gray-600">Loading…</p>
  <div v-else class="flex flex-col gap-6">
    <section class="bg-white rounded-2xl border border-gray-200 p-5 flex flex-col gap-4" aria-labelledby="stores-h">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 id="stores-h" class="text-lg text-gray-900">Coaches’ stores</h2>
        <div class="flex rounded-xl bg-gray-100 p-1" role="group" aria-label="Period">
          <button v-for="[value, label] in ([['month', 'This month'], ['all', 'All time']] as const)" :key="value" type="button" :aria-pressed="period === value"
            :class="['px-3 min-h-[40px] rounded-lg text-sm font-semibold', period === value ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600']" @click="period = value">{{ label }}</button>
        </div>
      </div>
      <p v-if="!sales.totals.length" class="text-sm text-gray-700">{{ period === 'month' ? 'No sales yet this month.' : 'No sales yet.' }}</p>
      <dl v-for="t in sales.totals" :key="t.currency" class="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-3">
        <div><dt class="text-sm text-gray-600">CoachHub’s share</dt><dd class="text-xl font-bold text-gray-900">{{ formatMoney(t.fee, t.currency) }}</dd></div>
        <div><dt class="text-sm text-gray-600">Paid by buyers</dt><dd class="text-xl font-semibold text-gray-900">{{ formatMoney(t.gross, t.currency) }}</dd></div>
        <div><dt class="text-sm text-gray-600">Refunded</dt><dd class="text-xl font-semibold text-gray-900">{{ formatMoney(t.refunded, t.currency) }}</dd></div>
        <div><dt class="text-sm text-gray-600">Payments</dt><dd class="text-xl font-semibold text-gray-900">{{ t.payments }}</dd></div>
      </dl>

      <ul v-if="items.length" class="divide-y divide-gray-100 border-t border-gray-100">
        <li v-for="x in items" :key="x.id" class="py-3 flex items-center justify-between gap-3">
          <div class="min-w-0">
            <p class="text-sm font-semibold text-gray-900 truncate">{{ x.title }}</p>
            <p class="text-sm text-gray-600">{{ x.buyer }} paid {{ x.coach }}, {{ shortDate(x.paid_at) }}</p>
          </div>
          <p class="text-sm font-semibold text-gray-900 text-right flex-shrink-0">{{ formatMoney(x.amount_cents, x.currency) }}
            <span class="block font-normal text-gray-600">{{ x.refunded_cents >= x.amount_cents ? 'Refunded' : `Share ${formatMoney(x.fee_cents, x.currency)}` }}</span>
            <span v-if="x.refunded_cents && x.refunded_cents < x.amount_cents" class="block font-normal text-gray-600">{{ formatMoney(x.refunded_cents, x.currency) }} refunded</span></p>
        </li>
      </ul>
      <button v-if="items.length < sales.total" type="button" class="btn-secondary min-h-[44px] self-start" :disabled="loading" @click="load(true)">Show more</button>
    </section>

    <section class="bg-white rounded-2xl border border-gray-200 p-5" aria-labelledby="now-h">
      <h2 id="now-h" class="text-lg text-gray-900 mb-2">Right now</h2>
      <dl class="divide-y divide-gray-100 text-sm">
        <div v-for="c in counts" :key="c.label" class="flex justify-between gap-3 py-2"><dt class="text-gray-700">{{ c.label }}</dt><dd class="font-semibold text-gray-900">{{ c.value }}</dd></div>
      </dl>
      <p class="text-sm text-gray-600 mt-2">Plan income and card fees are in <a href="https://dashboard.stripe.com/" target="_blank" rel="noopener" class="font-semibold text-summit-700 underline">Stripe</a>.</p>
    </section>
  </div>
</template>
