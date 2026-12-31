<script setup lang="ts">
/** The coach's shop: get set up, answer applications, do one-off jobs, manage offers, see sales. */
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { plansService } from '@/services/plans'
import { getOrCreateConversation } from '@/services/messages'
import {
  CURRENCIES, KIND_LABELS, deleteProduct, getCoachPage, getPayoutAccount, listApplications, listMyProducts, listOpenSales, listPayments, priceLabel,
  refreshPayoutStatus, startPayoutOnboarding, storeError, storeUrl, type ApplicationRow, type CoachPage, type PaymentRow, type SaleRow,
} from '@/services/store'
import type { CoachPayoutAccount, StoreCurrency, StoreProduct } from '@/types/database'
import PageHeader from '@/components/ui/PageHeader.vue'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import ProductEditor from '@/components/store/ProductEditor.vue'
import PageEditor from '@/components/store/PageEditor.vue'
import StoreInbox from '@/components/store/StoreInbox.vue'
import StoreSales from '@/components/store/StoreSales.vue'

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()
const coachId = authStore.user!.id

const loading = ref(true)
const error = ref('')
const payout = ref<CoachPayoutAccount | null>(null)
const page = ref<CoachPage>({ store_headline: null, store_about: null, store_video_url: null, accepts_athletes: true })
const products = ref<StoreProduct[]>([])
const openSales = ref<SaleRow[]>([])
const payments = ref<PaymentRow[]>([])
const applications = ref<ApplicationRow[]>([])
const plans = ref<{ id: string; name: string }[]>([])
const groups = ref<{ id: string; name: string }[]>([])

const jobs = computed(() => openSales.value.filter(o => o.kind === 'service').sort((a, b) => (a.due_date ?? '9').localeCompare(b.due_date ?? '9')))
const clients = computed(() => openSales.value.filter(o => o.kind !== 'service'))
const link = computed(() => storeUrl(authStore.profile?.username ?? ''))
const currency = computed<StoreCurrency>(() => {
  const own = payout.value?.default_currency as StoreCurrency
  return CURRENCIES.includes(own) ? own : 'aud'
})

async function loadActivity() {
  const [open, paid, apps] = await Promise.all([listOpenSales(coachId), listPayments(coachId), listApplications(coachId)])
  openSales.value = open
  payments.value = paid
  applications.value = apps
}
async function load() {
  loading.value = true
  error.value = ''
  try {
    const [account, mine, about, pl, gr] = await Promise.all([
      getPayoutAccount(coachId), listMyProducts(coachId), getCoachPage(coachId), plansService.getCoachPlans(coachId), plansService.getCoachGroups(coachId), loadActivity(),
    ])
    payout.value = account
    products.value = mine
    if (about) page.value = about
    plans.value = pl.map(x => ({ id: x.id, name: x.name }))
    groups.value = gr
  } catch (e) {
    console.error('store:', e)
    error.value = 'Your store didn’t load. Check your connection and try again.'
  } finally {
    loading.value = false
  }
}
/** After an action: refresh the lists without blanking the page */
const refresh = () => loadActivity().catch(e => { console.error(e); error.value = 'That worked, but the list didn’t refresh. Reload the page.' })

onMounted(async () => {
  await load()
  // Back from Stripe, or still waiting on it: ask Stripe how it's going
  if (payout.value && (route.query.payouts || !payout.value.charges_enabled)) {
    try { payout.value = await refreshPayoutStatus() } catch (e) { console.error('payout status:', e) }
    if (route.query.payouts) router.replace({ query: {} })
  }
})

// ─── Getting set up ─────────────────────────────────────────────────
const COUNTRIES = [['AU', 'Australia'], ['NZ', 'New Zealand'], ['US', 'United States'], ['GB', 'United Kingdom'], ['CA', 'Canada'], ['IE', 'Ireland']]
const country = ref('AU')
const connecting = ref(false)
const payouts = computed<'none' | 'incomplete' | 'pending' | 'ready'>(() =>
  !payout.value ? 'none' : payout.value.charges_enabled ? 'ready' : payout.value.details_submitted ? 'pending' : 'incomplete')
const payoutText = computed(() => ({
  none: 'Buyers pay your own Stripe account, and Stripe pays your bank. It takes about ten minutes: have your ID and bank details ready.',
  incomplete: 'Stripe still needs a few details before you can take payments.',
  pending: 'Stripe is checking your details. You can carry on setting up in the meantime.',
  ready: 'You can take payments. Bank payouts and tax details are in your Stripe Dashboard.',
}[payouts.value]))
const hasPage = computed(() => !!(page.value.store_headline && page.value.store_about))
const hasOffer = computed(() => products.value.some(p => p.is_published))
const ready = computed(() => payouts.value === 'ready' && hasPage.value && hasOffer.value)

async function connectPayouts() {
  connecting.value = true
  error.value = ''
  try {
    window.location.href = await startPayoutOnboarding(country.value, authStore.profile!.username)
  } catch (e) {
    error.value = storeError(e, 'Stripe didn’t open. Try again.')
    connecting.value = false
  }
}

const copied = ref('')
/** The whole page, or the one link that takes an athlete from an offer to paying and joining */
async function share(offer?: StoreProduct) {
  const url = storeUrl(authStore.profile?.username ?? '', offer?.id)
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      await navigator.share({ title: offer?.title || page.value.store_headline || authStore.displayName, url })
      return
    }
    await navigator.clipboard.writeText(url)
    copied.value = offer?.id ?? 'page'
    setTimeout(() => (copied.value = ''), 2000)
  } catch { /* closed the share sheet, or no clipboard: the address is on the page to copy */ }
}

// ─── Offers ─────────────────────────────────────────────────────────
const editing = ref<{ product: StoreProduct | null } | null>(null)
const editingPage = ref(false)
const removing = ref<StoreProduct | null>(null)
const removeBusy = ref(false)

function saved(p: StoreProduct) {
  const i = products.value.findIndex(x => x.id === p.id)
  if (i >= 0) products.value.splice(i, 1, p)
  else products.value.push(p)
  editing.value = null
}
async function remove() {
  removeBusy.value = true
  try {
    await deleteProduct(removing.value!.id)
    products.value = products.value.filter(x => x.id !== removing.value!.id)
  } catch (e) {
    error.value = storeError(e, 'It wasn’t deleted. Try again.')
  } finally {
    removeBusy.value = false
    removing.value = null
  }
}
const delivers = (p: StoreProduct) => {
  const plan = plans.value.find(x => x.id === p.plan_id)?.name
  if (p.kind === 'program') return plan ? `Sends ${plan}${p.joins_roster ? ', joins your roster' : ''}` : 'No plan chosen'
  if (p.kind === 'service') return p.turnaround_days ? `Due ${p.turnaround_days} days after buying` : 'No due date'
  if (p.kind === 'squad') return groups.value.find(g => g.id === p.group_id)?.name ? `Joins ${groups.value.find(g => g.id === p.group_id)!.name}` : 'No group chosen'
  return plan ? `Starts with ${plan}` : 'You write their training'
}

async function message(userId: string) {
  error.value = ''
  try {
    const conversation = await getOrCreateConversation(coachId, userId)
    router.push(`/messages/${conversation.id}`)
  } catch (e) {
    error.value = storeError(e, 'The conversation didn’t open. Try again.')
  }
}
</script>

<template>
  <div class="pb-20">
    <PageHeader title="Store" />
    <div class="max-w-4xl mx-auto px-4 py-5 flex flex-col gap-6">
      <div v-if="error" role="alert" class="flex items-center justify-between gap-3 text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">
        <span>{{ error }}</span>
        <button v-if="!loading && !authStore.loading" type="button" class="font-semibold underline min-h-[32px]" @click="load">Reload</button>
      </div>
      <p v-if="loading" role="status" class="text-sm text-gray-600">Loading your store…</p>

      <template v-else>
        <section class="bg-white rounded-2xl border border-gray-200 p-5 flex flex-col gap-3" aria-labelledby="page-h">
          <h2 id="page-h" class="font-display text-lg font-semibold text-gray-900">{{ ready ? 'Your page is ready to share' : 'Get ready to sell' }}</h2>
          <p class="text-sm text-gray-700 break-all">{{ link }}</p>
          <p v-if="authStore.profile?.is_private" class="text-sm text-amber-900 bg-amber-50 rounded-lg px-3 py-2">Your account is private, so only your followers and clients can open this page. <router-link to="/settings" class="font-semibold underline">Change it in Settings</router-link>.</p>
          <div class="flex flex-wrap gap-2">
            <button type="button" class="btn-primary min-h-[44px] text-sm" @click="share()">{{ copied === 'page' ? 'Link copied' : 'Share' }}</button>
            <router-link :to="`/store/${authStore.profile?.username}`" class="btn-secondary min-h-[44px] text-sm">View page</router-link>
            <button type="button" class="btn-secondary min-h-[44px] text-sm" @click="editingPage = true">Edit page</button>
          </div>

          <ol v-if="!ready" class="divide-y divide-gray-100 border-t border-gray-100 mt-1">
            <li class="py-4 flex gap-3">
              <span :class="['w-6 h-6 rounded-full flex-shrink-0 flex items-center justify-center text-sm font-bold', payouts === 'ready' ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-700']">{{ payouts === 'ready' ? '✓' : 1 }}</span>
              <div class="flex-1 min-w-0 flex flex-col gap-2 items-start">
                <h3 class="font-semibold text-gray-900">Set up payouts</h3>
                <p class="text-sm text-gray-700">{{ payoutText }}</p>
                <template v-if="payouts === 'none'">
                  <p class="text-sm text-gray-700">You’re the seller, so you look after any sales tax or GST on what you sell.</p>
                  <label class="text-sm font-medium text-gray-700 w-full max-w-xs">Where you’re based
                    <select v-model="country" class="input mt-1"><option v-for="[code, name] in COUNTRIES" :key="code" :value="code">{{ name }}</option></select>
                  </label>
                </template>
                <button v-if="payouts === 'none' || payouts === 'incomplete'" type="button" class="btn-primary min-h-[44px] text-sm" :disabled="connecting" @click="connectPayouts">{{ connecting ? 'Opening Stripe…' : payouts === 'none' ? 'Set up with Stripe' : 'Continue with Stripe' }}</button>
              </div>
            </li>
            <li class="py-4 flex gap-3">
              <span :class="['w-6 h-6 rounded-full flex-shrink-0 flex items-center justify-center text-sm font-bold', hasPage ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-700']">{{ hasPage ? '✓' : 2 }}</span>
              <div class="flex-1 min-w-0 flex flex-col gap-2 items-start">
                <h3 class="font-semibold text-gray-900">Introduce yourself</h3>
                <template v-if="!hasPage">
                  <p class="text-sm text-gray-700">A headline and a few words about how you coach.</p>
                  <button type="button" class="btn-secondary min-h-[44px] text-sm" @click="editingPage = true">Write it</button>
                </template>
              </div>
            </li>
            <li class="pt-4 flex gap-3">
              <span :class="['w-6 h-6 rounded-full flex-shrink-0 flex items-center justify-center text-sm font-bold', hasOffer ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-700']">{{ hasOffer ? '✓' : 3 }}</span>
              <div class="flex-1 min-w-0 flex flex-col gap-2 items-start">
                <h3 class="font-semibold text-gray-900">Add something to sell</h3>
                <template v-if="!hasOffer">
                  <p class="text-sm text-gray-700">A program, a one-off service, coaching or a squad.</p>
                  <button type="button" class="btn-secondary min-h-[44px] text-sm" @click="editing = { product: null }">New offer</button>
                </template>
              </div>
            </li>
          </ol>
          <p v-else class="text-sm text-gray-600">{{ payoutText }} <a href="https://dashboard.stripe.com/" target="_blank" rel="noopener" class="font-semibold text-summit-700 underline">Open Stripe</a></p>
        </section>

        <StoreInbox :applications="applications" :jobs="jobs" @changed="refresh" @message="message" />

        <section aria-labelledby="offers-h" class="flex flex-col gap-3">
          <div class="flex items-center justify-between gap-3">
            <h2 id="offers-h" class="font-display text-lg font-semibold text-gray-900">Offers</h2>
            <button type="button" class="btn-primary min-h-[44px] text-sm" @click="editing = { product: null }">New offer</button>
          </div>
          <p v-if="!products.length" class="text-sm text-gray-700 bg-white rounded-2xl border border-dashed border-gray-300 p-6 text-center">Nothing for sale yet.</p>
          <ul v-else class="grid gap-3 md:grid-cols-2">
            <li v-for="p in products" :key="p.id" class="bg-white rounded-2xl border border-gray-200 p-4 flex flex-col gap-1.5">
              <div class="flex items-start justify-between gap-2">
                <h3 class="font-semibold text-gray-900 min-w-0 break-words">{{ p.title }}</h3>
                <span :class="['text-xs font-semibold rounded-full px-2.5 py-1 flex-shrink-0', p.is_published ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-700']">{{ p.is_published ? 'On your page' : 'Draft' }}</span>
              </div>
              <p class="text-sm text-gray-700">{{ KIND_LABELS[p.kind].name }}, <strong class="text-gray-900">{{ priceLabel(p) }}</strong></p>
              <p class="text-sm text-gray-600">{{ delivers(p) }}<template v-if="p.max_active">. {{ p.max_active }} spots</template><template v-if="p.requires_application">. Apply first</template></p>
              <div class="flex flex-wrap gap-2 mt-1">
                <button v-if="p.is_published" type="button" class="btn-primary min-h-[44px] text-sm" :aria-label="`Share the link to ${p.title}`" @click="share(p)">{{ copied === p.id ? 'Link copied' : 'Share link' }}</button>
                <button type="button" class="btn-secondary min-h-[44px] text-sm" @click="editing = { product: p }">Edit</button>
                <button type="button" class="min-h-[44px] text-sm font-semibold px-3 text-red-700 hover:bg-red-50 rounded-lg" @click="removing = p">Delete</button>
              </div>
            </li>
          </ul>
        </section>

        <StoreSales :payments="payments" :clients="clients" @changed="refresh" @message="message" />
      </template>
    </div>

    <ProductEditor v-if="editing" :coach-id="coachId" :product="editing.product" :currency="currency" :plans="plans" :groups="groups" :can-take-payments="payouts === 'ready'" @close="editing = null" @saved="saved" />
    <PageEditor v-if="editingPage" :coach-id="coachId" :page="page" @close="editingPage = false" @saved="p => { page = p; editingPage = false }" />
    <ConfirmDialog :open="!!removing" :title="`Delete ${removing?.title}?`" message="It comes off your page. People who bought it keep what they have, and subscriptions carry on until you end them." confirm-text="Delete" :loading="removeBusy" @confirm="remove" @cancel="removing = null" />
  </div>
</template>
