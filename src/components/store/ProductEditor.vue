<script setup lang="ts">
/** Create or edit something for sale. */
import { computed, onMounted, ref, watch } from 'vue'
import BottomSheet from '@/components/ui/BottomSheet.vue'
import {
  CURRENCIES, KINDS, KIND_LABELS, PLATFORM_FEE_PERCENT, formatMoney, isRecurring, parsePrice, planSize, saveProduct, storeError, validateDraft, type ProductDraft,
} from '@/services/store'
import type { StoreCurrency, StoreProduct, StoreProductKind } from '@/types/database'

const props = defineProps<{
  coachId: string
  product: StoreProduct | null
  currency: StoreCurrency
  plans: { id: string; name: string }[]
  groups: { id: string; name: string }[]
  canTakePayments: boolean
}>()
const emit = defineEmits<{ (e: 'close'): void; (e: 'saved', p: StoreProduct): void }>()

const p = props.product
const draft = ref<ProductDraft>({
  id: p?.id,
  kind: p?.kind ?? 'program',
  title: p?.title ?? '',
  description: p?.description ?? '',
  price_cents: p?.price_cents ?? 0,
  currency: p?.currency ?? props.currency,
  billing_interval: p?.billing_interval ?? null,
  plan_id: p?.plan_id ?? null,
  group_id: p?.group_id ?? null,
  is_published: p?.is_published ?? true,
  requires_application: p?.requires_application ?? false,
  joins_roster: p?.joins_roster ?? false,
  max_active: p?.max_active ?? null,
  turnaround_days: p?.turnaround_days ?? null,
  buyer_question: p?.buyer_question ?? '',
})
const price = ref(p ? String(p.price_cents / 100) : '')
const saving = ref(false)
const error = ref('')
const size = ref<{ weeks: number; sessions: number } | null>(null)
/** Someone who bought it already keeps the kind they bought */
const kindLocked = computed(() => !!draft.value.id)
const recurring = computed(() => isRecurring(draft.value.kind))
const cents = computed(() => parsePrice(price.value))
const youGet = computed(() => Number.isFinite(cents.value) && cents.value >= 100
  ? formatMoney(cents.value - Math.round((cents.value * PLATFORM_FEE_PERCENT) / 100), draft.value.currency) : null)

function setKind(kind: StoreProductKind) {
  draft.value.kind = kind
  draft.value.billing_interval = isRecurring(kind) ? draft.value.billing_interval ?? 'month' : null
}
/** An empty number box gives '' */
const whole = (v: unknown) => (v === '' || v === null || v === undefined ? null : Number(v))

async function measure() {
  const id = draft.value.plan_id
  size.value = null
  if (!id || draft.value.kind !== 'program') return
  try {
    const found = await planSize(id)
    if (draft.value.plan_id === id) size.value = found
  } catch (e) {
    console.error('plan size:', e)
  }
}
watch(() => [draft.value.plan_id, draft.value.kind], measure)
onMounted(measure)

async function save() {
  const d: ProductDraft = { ...draft.value, price_cents: cents.value, max_active: whole(draft.value.max_active), turnaround_days: whole(draft.value.turnaround_days) }
  error.value = validateDraft(d) ?? ''
  if (!error.value && d.is_published && d.kind === 'program') {
    await measure()
    if (size.value?.sessions === 0) error.value = 'This plan has no sessions yet, so a buyer would get nothing. Add sessions in the Planner first, or save this as a draft.'
  }
  if (error.value) return
  saving.value = true
  try {
    emit('saved', await saveProduct(props.coachId, d))
  } catch (e) {
    error.value = storeError(e, 'It wasn’t saved. Try again.')
    saving.value = false
  }
}
</script>

<template>
  <BottomSheet :title="draft.id ? 'Edit offer' : 'New offer'" @close="emit('close')">
    <form class="flex flex-col gap-4" novalidate @submit.prevent="save">
      <fieldset v-if="!kindLocked">
        <legend class="label">What are you selling?</legend>
        <div class="grid grid-cols-2 gap-2">
          <button v-for="k in KINDS" :key="k" type="button" :aria-pressed="draft.kind === k"
            :class="['rounded-xl border px-3 min-h-[48px] text-sm text-left', draft.kind === k ? 'border-summit-800 bg-summit-50 font-semibold text-summit-900' : 'border-gray-300 text-gray-700']"
            @click="setKind(k)">{{ KIND_LABELS[k].name }}</button>
        </div>
      </fieldset>
      <p class="text-sm text-gray-600 -mt-2">{{ KIND_LABELS[draft.kind].coach }}</p>

      <div>
        <label class="label" for="offer-title">Name</label>
        <input id="offer-title" v-model="draft.title" type="text" maxlength="120" class="input" :placeholder="KIND_LABELS[draft.kind].example" />
      </div>
      <div>
        <label class="label" for="offer-description">Description</label>
        <textarea id="offer-description" v-model="draft.description" rows="4" maxlength="4000" class="input" placeholder="Who it’s for, what’s included, what they need"></textarea>
      </div>

      <div v-if="draft.kind === 'program' || draft.kind === 'coaching'">
        <label class="label" for="offer-plan">{{ draft.kind === 'program' ? 'Plan the buyer gets' : 'Starting plan (optional)' }}</label>
        <select id="offer-plan" v-model="draft.plan_id" class="input">
          <option :value="null">{{ draft.kind === 'program' ? 'Choose a plan' : 'None, I’ll write it for them' }}</option>
          <option v-for="x in plans" :key="x.id" :value="x.id">{{ x.name }}</option>
        </select>
        <p v-if="draft.kind === 'program' && !plans.length" class="mt-1 text-sm text-gray-600">You need a plan first. <router-link to="/coach/planner" class="font-semibold text-summit-700 underline">Build one</router-link> or <router-link to="/coach/import" class="font-semibold text-summit-700 underline">import one</router-link>.</p>
        <p v-else-if="size" :class="['mt-1 text-sm', size.sessions ? 'text-gray-600' : 'text-amber-800']">{{ size.weeks }} weeks, {{ size.sessions }} sessions. Buyers get the plan as it is on the day they buy.</p>
      </div>
      <div v-if="draft.kind === 'squad'">
        <label class="label" for="offer-group">Group buyers join</label>
        <select id="offer-group" v-model="draft.group_id" class="input">
          <option :value="null">Choose a group</option>
          <option v-for="g in groups" :key="g.id" :value="g.id">{{ g.name }}</option>
        </select>
        <p v-if="!groups.length" class="mt-1 text-sm text-gray-600">You need a group first. <router-link to="/coach/groups" class="font-semibold text-summit-700 underline">Make one</router-link>.</p>
      </div>

      <div class="grid gap-3" :class="recurring ? 'grid-cols-3' : 'grid-cols-2'">
        <div>
          <label class="label" for="offer-price">Price</label>
          <input id="offer-price" v-model="price" type="text" inputmode="decimal" class="input" placeholder="49" />
        </div>
        <div>
          <label class="label" for="offer-currency">Currency</label>
          <select id="offer-currency" v-model="draft.currency" class="input"><option v-for="c in CURRENCIES" :key="c" :value="c">{{ c.toUpperCase() }}</option></select>
        </div>
        <div v-if="recurring">
          <label class="label" for="offer-interval">Every</label>
          <select id="offer-interval" v-model="draft.billing_interval" class="input"><option value="week">Week</option><option value="month">Month</option></select>
        </div>
      </div>
      <p v-if="youGet" class="text-sm text-gray-600 -mt-2">You get {{ youGet }}{{ recurring ? ` a ${draft.billing_interval}` : '' }} after CoachHub’s {{ PLATFORM_FEE_PERCENT }}%, before Stripe’s card fee.</p>
      <p v-if="recurring && draft.id && Number.isFinite(cents) && cents !== product?.price_cents" class="text-sm text-gray-600 -mt-2">People already subscribed keep paying the old price.</p>

      <label v-if="draft.kind === 'program'" class="flex items-start gap-3 min-h-[44px]">
        <input v-model="draft.joins_roster" type="checkbox" class="mt-0.5 w-5 h-5 accent-summit-800 flex-shrink-0" />
        <span class="text-sm text-gray-800"><strong class="block">Add buyers to my roster</strong> You coach them through it: you see their results, and they get your welcome package. Uses a seat each.</span>
      </label>
      <template v-if="draft.kind === 'service'">
        <div>
          <label class="label" for="offer-question">What do you need from the buyer? (optional)</label>
          <input id="offer-question" v-model="draft.buyer_question" type="text" maxlength="300" class="input" placeholder="e.g. Which lift, and what feels wrong?" />
        </div>
        <div>
          <label class="label" for="offer-days">Days to deliver (optional)</label>
          <input id="offer-days" v-model="draft.turnaround_days" type="number" inputmode="numeric" min="1" max="90" class="input" placeholder="7" />
        </div>
      </template>
      <template v-if="recurring">
        <div>
          <label class="label" for="offer-spots">Spots (optional)</label>
          <input id="offer-spots" v-model="draft.max_active" type="number" inputmode="numeric" min="1" max="1000" class="input" placeholder="No limit" />
        </div>
        <label class="flex items-start gap-3 min-h-[44px]">
          <input v-model="draft.requires_application" type="checkbox" class="mt-0.5 w-5 h-5 accent-summit-800 flex-shrink-0" />
          <span class="text-sm text-gray-800"><strong class="block">Ask people to apply first</strong> You accept them before they can pay.</span>
        </label>
      </template>

      <label class="flex items-start gap-3 min-h-[44px]">
        <input v-model="draft.is_published" type="checkbox" class="mt-0.5 w-5 h-5 accent-summit-800 flex-shrink-0" />
        <span class="text-sm text-gray-800"><strong class="block">Show it on my page</strong> {{ draft.is_published && !canTakePayments ? 'People can see it, but can’t pay until payouts are set up.' : 'Leave this off to keep it as a draft.' }}</span>
      </label>

      <p v-if="error" role="alert" class="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">{{ error }}</p>
      <button type="submit" class="btn-primary min-h-[48px]" :disabled="saving">{{ saving ? 'Saving…' : 'Save' }}</button>
    </form>
  </BottomSheet>
</template>
