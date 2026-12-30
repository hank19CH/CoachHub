<script setup lang="ts">
/** What someone has bought or applied for: status, card, cancelling, messaging the coach, reviews. */
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { getOrCreateConversation } from '@/services/messages'
import {
  canReview, cancelSubscription, leaveReview, listMyApplications, listPurchases, openCardPage, orderStatus, priceLabel, resumeSubscription, shortDate, storeError, withdrawApplication,
  type MyApplicationRow, type PurchaseRow,
} from '@/services/store'
import PageHeader from '@/components/ui/PageHeader.vue'
import BottomSheet from '@/components/ui/BottomSheet.vue'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import StarRating from '@/components/store/StarRating.vue'

const router = useRouter()
const authStore = useAuthStore()
const userId = authStore.user!.id

const purchases = ref<PurchaseRow[]>([])
const applications = ref<MyApplicationRow[]>([])
const loading = ref(true)
const error = ref('')
const busy = ref('')
const cancelling = ref<PurchaseRow | null>(null)
const reviewing = ref<PurchaseRow | null>(null)
const stars = ref(0)
const words = ref('')

/** Only applications that still matter: waiting, or accepted for something not bought yet */
const waiting = computed(() => applications.value.filter(a =>
  a.status === 'pending' || (a.status === 'accepted' && a.product_id && !purchases.value.some(p => p.product_id === a.product_id && p.created_at > (a.decided_at ?? '')))))

async function load() {
  [purchases.value, applications.value] = await Promise.all([listPurchases(userId), listMyApplications(userId)])
}
onMounted(async () => {
  try {
    await load()
  } catch (e) {
    console.error('purchases:', e)
    error.value = 'Your purchases didn’t load. Check your connection and reload.'
  } finally {
    loading.value = false
  }
})

async function act(id: string, work: () => Promise<unknown>, fallback: string) {
  busy.value = id
  error.value = ''
  try {
    await work()
    await load()
    return true
  } catch (e) {
    error.value = storeError(e, fallback)
    return false
  } finally {
    busy.value = ''
  }
}
async function cancel() {
  await act(cancelling.value!.id, () => cancelSubscription(cancelling.value!.id), 'It wasn’t cancelled. Try again.')
  cancelling.value = null
}
async function changeCard(r: PurchaseRow) {
  busy.value = r.id
  error.value = ''
  try {
    window.location.href = await openCardPage(r.id)
  } catch (e) {
    error.value = storeError(e, 'The card page didn’t open. Try again.')
    busy.value = ''
  }
}
function review(r: PurchaseRow) {
  reviewing.value = r
  stars.value = r.review?.rating ?? 0
  words.value = r.review?.body ?? ''
  error.value = ''
}
async function sendReview() {
  if (await act(reviewing.value!.id, () => leaveReview(reviewing.value!.id, stars.value, words.value), 'Your review wasn’t saved. Try again.')) reviewing.value = null
}
async function message(coachId: string) {
  error.value = ''
  try {
    router.push(`/messages/${(await getOrCreateConversation(userId, coachId)).id}`)
  } catch (e) {
    error.value = storeError(e, 'The conversation didn’t open. Try again.')
  }
}

const isLive = (r: PurchaseRow) => r.status === 'active' || r.status === 'past_due'
function detail(r: PurchaseRow): string {
  if (r.status === 'past_due') return 'Your last payment didn’t go through. Update your card to keep your place.'
  if (r.status === 'active' && r.current_period_end) return r.cancel_at_period_end ? `${r.ended_by_coach ? 'Your coach has ended this. It stops on' : 'Ends'} ${shortDate(r.current_period_end)}. You won’t be charged again.` : `Renews ${shortDate(r.current_period_end)}`
  if (r.status === 'paid' && r.kind === 'program' && r.start_date) return `Starts the week of ${shortDate(r.start_date)}`
  if (r.status === 'paid' && r.kind === 'service') return r.delivered_at ? `Done ${shortDate(r.delivered_at)}` : r.due_date ? `Due ${shortDate(r.due_date)}` : ''
  return ''
}
</script>

<template>
  <div class="pb-20">
    <PageHeader title="Purchases" show-back />
    <div class="max-w-2xl mx-auto px-4 py-5 flex flex-col gap-4">
      <p v-if="error && !reviewing" role="alert" class="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">{{ error }}</p>
      <p v-if="loading" role="status" class="text-sm text-gray-600">Loading…</p>
      <template v-else>
        <section v-if="waiting.length" aria-labelledby="apps-h" class="flex flex-col gap-3">
          <h2 id="apps-h" class="font-display text-lg font-semibold text-gray-900">Applications</h2>
          <article v-for="a in waiting" :key="a.id" class="bg-white rounded-2xl border border-gray-200 p-4 flex flex-col gap-2 items-start">
            <p class="text-sm text-gray-800"><strong class="text-gray-900">{{ a.product?.title ?? 'Coaching' }}</strong> with {{ a.coach?.display_name ?? 'a coach' }}</p>
            <p v-if="a.reply" class="text-sm text-gray-900 bg-gray-50 rounded-xl px-3 py-2 whitespace-pre-line break-words">{{ a.reply }}</p>
            <template v-if="a.status === 'accepted'">
              <p class="text-sm text-gray-700">You’re accepted. Pay to get started.</p>
              <router-link v-if="a.coach" :to="`/store/${a.coach.username}`" class="btn-primary min-h-[44px] text-sm">Finish signing up</router-link>
            </template>
            <template v-else>
              <p class="text-sm text-gray-600">Sent {{ shortDate(a.created_at) }}. Waiting for a reply.</p>
              <button type="button" class="min-h-[44px] text-sm font-semibold text-red-700" :disabled="busy === a.id" @click="act(a.id, () => withdrawApplication(a.id), 'It wasn’t withdrawn. Try again.')">Withdraw</button>
            </template>
          </article>
        </section>

        <div v-if="!purchases.length" class="bg-white rounded-2xl border border-gray-200 p-6 text-center flex flex-col items-center gap-3">
          <p class="text-sm text-gray-700">You haven’t bought anything yet.</p>
          <router-link to="/coaches" class="btn-primary min-h-[44px]">Find a coach</router-link>
        </div>
        <ul v-else class="flex flex-col gap-3">
          <li v-for="r in purchases" :key="r.id" class="bg-white rounded-2xl border border-gray-200 p-4 flex flex-col gap-2">
            <div class="flex items-start justify-between gap-3">
              <div class="min-w-0">
                <h2 class="font-semibold text-gray-900 break-words">{{ r.title }}</h2>
                <router-link v-if="r.coach" :to="`/store/${r.coach.username}`" class="text-sm text-summit-700">{{ r.coach.display_name }}</router-link>
              </div>
              <span :class="['text-xs font-semibold rounded-full px-2.5 py-1 flex-shrink-0', orderStatus(r).tone]">{{ orderStatus(r).label }}</span>
            </div>
            <p class="text-sm text-gray-900">{{ priceLabel({ price_cents: r.amount_cents, currency: r.currency, billing_interval: r.billing_interval }) }}, bought {{ shortDate(r.created_at) }}</p>
            <p v-if="detail(r)" :class="['text-sm', r.status === 'past_due' ? 'text-red-700' : 'text-gray-700']">{{ detail(r) }}</p>
            <div v-if="r.review" class="flex items-center gap-2 text-sm text-gray-600"><StarRating :value="r.review.rating" /> Your review</div>
            <div class="flex flex-wrap gap-2">
              <button v-if="isLive(r) && r.stripe_customer_id" type="button" :class="[r.status === 'past_due' ? 'btn-primary' : 'btn-secondary', 'min-h-[44px] text-sm']" :disabled="busy === r.id" @click="changeCard(r)">{{ r.status === 'past_due' ? 'Update card' : 'Card and receipts' }}</button>
              <button type="button" class="btn-secondary min-h-[44px] text-sm" @click="message(r.coach_id)">Message</button>
              <button v-if="canReview(r)" type="button" class="btn-secondary min-h-[44px] text-sm" @click="review(r)">{{ r.review ? 'Edit review' : 'Leave a review' }}</button>
              <button v-if="r.status === 'active' && r.cancel_at_period_end && !r.ended_by_coach" type="button" class="btn-secondary min-h-[44px] text-sm" :disabled="busy === r.id" @click="act(r.id, () => resumeSubscription(r.id), 'It wasn’t changed. Try again.')">Keep it going</button>
              <button v-else-if="isLive(r) && !r.cancel_at_period_end" type="button" class="min-h-[44px] px-3 text-sm font-semibold text-red-700 hover:bg-red-50 rounded-lg" :disabled="busy === r.id" @click="cancelling = r">Cancel</button>
            </div>
          </li>
        </ul>
      </template>
    </div>

    <ConfirmDialog :open="!!cancelling" :title="`Cancel ${cancelling?.title}?`"
      :message="cancelling?.status === 'past_due' ? 'It ends now, and your card won’t be tried again.' : `You keep access until ${cancelling?.current_period_end ? shortDate(cancelling.current_period_end) : 'the end of the period'}, and you won’t be charged again.`"
      confirm-text="Cancel it" cancel-text="Keep it" :loading="!!busy" @confirm="cancel" @cancel="cancelling = null" />

    <BottomSheet v-if="reviewing" :title="`Review ${reviewing.title}`" @close="reviewing = null; error = ''">
      <form class="flex flex-col gap-4" @submit.prevent="sendReview">
        <StarRating :value="stars" editable @pick="n => stars = n" />
        <div>
          <label class="label" for="review-words">What was it like? (optional)</label>
          <textarea id="review-words" v-model="words" rows="4" maxlength="1000" class="input"></textarea>
        </div>
        <p class="text-sm text-gray-600">Reviews are public on the coach’s page and show your name.</p>
        <p v-if="error" role="alert" class="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">{{ error }}</p>
        <button type="submit" class="btn-primary min-h-[48px]" :disabled="!stars || !!busy">{{ busy ? 'Saving…' : 'Post review' }}</button>
      </form>
    </BottomSheet>
  </div>
</template>
