<script setup lang="ts">
/** One thing a coach sells, as a buyer sees it. */
import { computed } from 'vue'
import { KIND_LABELS, isRecurring, priceLabel, type PublicProduct } from '@/services/store'

const props = defineProps<{
  product: PublicProduct
  /** The coach can take payments */
  open: boolean
  signedIn: boolean
  isAthlete: boolean
  isOwner: boolean
}>()
const emit = defineEmits<{ (e: 'buy'): void; (e: 'apply'): void }>()

const facts = computed(() => {
  const p = props.product
  const list: string[] = []
  const n = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`
  if (p.kind === 'program' && p.sessions) list.push(n(p.weeks, 'week'), n(p.sessions, 'session'))
  if (p.joins_roster) list.push('With coaching')
  if (p.kind === 'service' && p.turnaround_days) list.push(`Done within ${n(p.turnaround_days, 'day')}`)
  if (isRecurring(p.kind)) list.push('Cancel any time')
  if (p.spots_left) list.push(`${n(p.spots_left, 'spot')} left`)
  return list
})

const needsAthlete = computed(() => props.signedIn && !props.isAthlete && props.product.kind !== 'service')
/** What stands between this visitor and buying, in the order it matters */
const state = computed<'owner' | 'subscribed' | 'full' | 'athlete' | 'apply' | 'applied' | 'closed' | 'buy'>(() => {
  const p = props.product
  if (props.isOwner) return 'owner'
  if (p.mine && isRecurring(p.kind)) return 'subscribed'
  if (p.spots_left === 0) return 'full'
  if (needsAthlete.value) return 'athlete'
  if (p.requires_application && p.application !== 'accepted') return p.application === 'pending' ? 'applied' : 'apply'
  return props.open ? 'buy' : 'closed'
})
const note = computed(() => ({
  owner: '',
  subscribed: 'You’re subscribed.',
  full: 'All spots are taken right now.',
  athlete: 'Training is delivered to athlete accounts.',
  apply: '',
  applied: 'You’ve applied. The coach will reply soon.',
  closed: 'Not taking payments yet.',
  buy: props.product.requires_application ? 'You’re accepted. Finish signing up to start.' : props.product.mine ? 'You’ve bought this before.' : '',
}[state.value]))
</script>

<template>
  <article class="bg-white rounded-2xl border border-gray-200 p-5 flex flex-col gap-3">
    <div>
      <p class="text-sm font-semibold text-summit-700">{{ KIND_LABELS[product.kind].name }}</p>
      <h3 class="font-display text-lg font-bold text-gray-900 break-words">{{ product.title }}</h3>
    </div>
    <p v-if="product.description" class="text-sm text-gray-700 whitespace-pre-line break-words">{{ product.description }}</p>
    <ul v-if="facts.length" class="flex flex-wrap gap-2">
      <li v-for="f in facts" :key="f" class="text-xs font-medium text-gray-700 bg-gray-100 rounded-full px-2.5 py-1">{{ f }}</li>
    </ul>
    <div class="mt-auto pt-1 flex items-center justify-between gap-3">
      <p class="text-xl font-bold text-gray-900">{{ priceLabel(product) }}</p>
      <button v-if="state === 'apply'" type="button" class="btn-primary min-h-[44px]" @click="emit('apply')">Apply</button>
      <button v-else-if="state === 'buy'" type="button" class="btn-primary min-h-[44px]" @click="emit('buy')">{{ isRecurring(product.kind) ? 'Subscribe' : product.mine ? 'Buy again' : 'Buy' }}</button>
      <router-link v-else-if="state === 'subscribed'" to="/purchases" class="btn-secondary min-h-[44px]">Manage</router-link>
    </div>
    <p v-if="note" class="text-sm text-gray-600">{{ note }}</p>
  </article>
</template>
