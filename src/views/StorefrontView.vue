<script setup lang="ts">
/**
 * A coach's public page: /store/:username. Who they are, what they offer, what buyers say. Anyone can
 * read it; buying and applying need an account, and signing up brings people straight back here.
 * /store/:username/:offer shows one offer first: the link a coach sends to someone who already knows them.
 */
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { getOrCreateConversation } from '@/services/messages'
import { confirmOrder, getStorefront, rememberReturnTo, shortDate, storeError, type PublicProduct, type Storefront } from '@/services/store'
import { normalizeVideoUrl, videoSource } from '@/utils/video'
import OfferCard from '@/components/store/OfferCard.vue'
import BuySheet from '@/components/store/BuySheet.vue'
import ApplySheet from '@/components/store/ApplySheet.vue'
import { fetchWelcomes } from '@/services/welcome'
import StarRating from '@/components/store/StarRating.vue'

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()

const username = computed(() => String(route.params.username ?? ''))
const store = ref<Storefront | null>(null)
const linked = computed(() => store.value?.products.find(p => p.id === route.params.offer) ?? null)
const shown = computed(() => linked.value ? [linked.value] : store.value?.products ?? [])
const loading = ref(true)
const error = ref('')
const buying = ref<PublicProduct | null>(null)
const applying = ref<{ product: PublicProduct | null } | null>(null)
const sent = ref(false)
const messaging = ref(false)

const coach = computed(() => store.value!.coach)
const isOwner = computed(() => !!store.value && authStore.profile?.id === coach.value.id)
const initials = computed(() => coach.value.display_name.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase())
const video = computed(() => videoSource(coach.value.video_url))
const website = computed(() => normalizeVideoUrl(coach.value.website_url)) // any safe web link
const chips = computed(() => [...new Set([...coach.value.sports, ...coach.value.specialties])])
const credentials = computed(() => [
  coach.value.experience_years ? `${coach.value.experience_years} year${coach.value.experience_years === 1 ? '' : 's'} coaching` : '',
  coach.value.location ?? '',
].filter(Boolean))

/** Applying for coaching in general, when the coach takes athletes on */
const generalApply = computed<'no' | 'apply' | 'applied'>(() => {
  if (!store.value || isOwner.value || store.value.is_my_coach || !coach.value.accepts_athletes) return 'no'
  if (authStore.isAuthenticated && !authStore.isAthlete) return 'no'
  return store.value.application === 'pending' ? 'applied' : 'apply'
})

async function load() {
  store.value = await getStorefront(username.value)
}

// ─── Back from Stripe ───────────────────────────────────────────────
const purchase = ref<'' | 'checking' | 'done' | 'slow' | 'cancelled'>('')
const bought = ref<{ kind: string; title: string } | null>(null)
const checklist = ref('') // the coach's welcome, if joining brought one
async function finishPurchase() {
  const orderId = String(route.query.order ?? '')
  if (route.query.purchase === 'cancelled') { purchase.value = 'cancelled'; return }
  if (route.query.purchase !== 'success' || !orderId || !authStore.isAuthenticated) return
  purchase.value = 'checking'
  for (let i = 0; i < 4; i++) {
    try {
      const order = await confirmOrder(orderId)
      if (order.fulfilled) {
        bought.value = order
        await load()
        if (order.kind !== 'service') {
          checklist.value = await fetchWelcomes().then(all => all.find(w => w.coach.id === coach.value.id)?.id ?? '', () => '')
        }
        purchase.value = 'done'
        return
      }
    } catch (e) {
      console.error('confirm order:', e)
    }
    await new Promise(r => setTimeout(r, 2000))
  }
  purchase.value = 'slow'
}

onMounted(async () => {
  try {
    await load()
    if (store.value) finishPurchase()
  } catch (e) {
    console.error('coach page:', e)
    error.value = 'This page didn’t load. Check your connection and try again.'
  } finally {
    loading.value = false
  }
})

function needsAccount(): boolean {
  if (authStore.isAuthenticated) return false
  rememberReturnTo(route.path)
  router.push({ name: 'signup', query: { redirect: route.path } })
  return true
}
const buy = (p: PublicProduct) => { if (!needsAccount()) buying.value = p }
const apply = (p: PublicProduct | null) => { if (!needsAccount()) applying.value = { product: p } }

async function applied() {
  applying.value = null
  sent.value = true
  await load().catch(e => console.error(e))
}

async function message() {
  messaging.value = true
  error.value = ''
  try {
    const conversation = await getOrCreateConversation(authStore.user!.id, coach.value.id)
    router.push(`/messages/${conversation.id}`)
  } catch (e) {
    error.value = storeError(e, 'The conversation didn’t open. Try again.')
    messaging.value = false
  }
}
</script>

<template>
  <div class="w-full max-w-5xl mx-auto px-4 py-6 pb-16 flex flex-col gap-6">
    <p v-if="loading" role="status" class="text-sm text-gray-600 text-center py-10">Loading…</p>

    <div v-else-if="!store" class="bg-white rounded-2xl border border-gray-200 p-6 text-center flex flex-col gap-2 items-center">
      <h1 class="font-display text-xl font-bold text-gray-900">{{ error ? 'Something went wrong' : 'No coach page here' }}</h1>
      <p class="text-sm text-gray-700">{{ error || 'The address may be wrong, or the coach’s account is private.' }}</p>
      <router-link v-if="authStore.isAuthenticated" to="/coaches" class="btn-secondary mt-2">Find a coach</router-link>
    </div>

    <template v-else>
      <p v-if="isOwner" class="text-sm text-gray-800 bg-summit-50 rounded-xl px-4 py-3">This is what visitors see. <router-link to="/coach/store" class="font-semibold text-summit-800 underline">Edit your page and offers</router-link></p>

      <div v-if="purchase === 'done'" role="status" class="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 flex flex-col gap-2 items-start">
        <p class="font-semibold text-emerald-900">You’re in: {{ bought?.title }}</p>
        <p class="text-sm text-emerald-900">{{ bought?.kind === 'program' ? 'Your sessions are on your calendar.' : bought?.kind === 'service' ? `${coach.display_name} has your order.` : `${coach.display_name} has been told and will send your training.` }}</p>
        <router-link v-if="checklist" :to="`/welcome/${checklist}`" class="btn-primary min-h-[44px]">Get started</router-link>
        <router-link v-else :to="bought?.kind === 'service' ? '/purchases' : '/athlete/dashboard'" class="btn-primary min-h-[44px]">{{ bought?.kind === 'service' ? 'See your purchase' : 'Go to your training' }}</router-link>
      </div>
      <p v-else-if="purchase === 'checking'" role="status" class="rounded-xl bg-gray-50 border border-gray-200 px-4 py-3 text-sm text-gray-800">Finishing your purchase…</p>
      <p v-else-if="purchase === 'slow'" role="status" class="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-sm text-amber-900">Your purchase is taking longer than usual. We’ll notify you when it’s ready, and it will show in <router-link to="/purchases" class="font-semibold underline">Purchases</router-link>. Don’t pay again.</p>
      <p v-else-if="purchase === 'cancelled'" role="status" class="rounded-xl bg-gray-50 border border-gray-200 px-4 py-3 text-sm text-gray-800">Checkout closed. You haven’t been charged.</p>
      <p v-if="sent" role="status" class="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm text-emerald-900">Application sent. We’ll notify you when {{ coach.display_name }} replies.</p>
      <p v-if="error" role="alert" class="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">{{ error }}</p>

      <header class="rounded-2xl bg-summit-800 text-white p-6 md:p-10 flex flex-col md:flex-row md:items-center gap-6">
        <img v-if="coach.avatar_url" :src="coach.avatar_url" alt="" class="w-24 h-24 md:w-36 md:h-36 rounded-full object-cover flex-shrink-0 ring-4 ring-white/20" />
        <span v-else class="w-24 h-24 md:w-36 md:h-36 rounded-full bg-white/15 font-bold text-3xl flex items-center justify-center flex-shrink-0" aria-hidden="true">{{ initials }}</span>
        <div class="min-w-0 flex flex-col gap-3">
          <div>
            <p class="font-semibold text-white/80">{{ coach.display_name }}</p>
            <h1 class="font-display text-2xl md:text-4xl font-bold break-words">{{ coach.headline || `Train with ${coach.display_name}` }}</h1>
          </div>
          <p v-if="credentials.length || store.rating" class="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-white/90">
            <a v-if="store.rating" href="#reviews" class="inline-flex items-center gap-1.5 underline-offset-2 hover:underline"><StarRating :value="store.rating" /> {{ store.rating }} ({{ store.review_count }})</a>
            <span v-for="c in credentials" :key="c">{{ c }}</span>
          </p>
          <ul v-if="chips.length" class="flex flex-wrap gap-2">
            <li v-for="c in chips" :key="c" class="text-xs font-medium bg-white/15 rounded-full px-2.5 py-1">{{ c }}</li>
          </ul>
          <div class="flex flex-wrap gap-3 pt-1">
            <a v-if="store.products.length" href="#offers" class="btn bg-white text-summit-800 hover:bg-summit-50 min-h-[44px]">{{ linked ? 'See the offer' : 'See what’s on offer' }}</a>
            <button v-if="generalApply === 'apply' && !linked" type="button" class="btn border border-white/40 text-white hover:bg-white/10 min-h-[44px]" @click="apply(null)">Apply for coaching</button>
            <button v-if="authStore.isAuthenticated && !isOwner" type="button" class="btn border border-white/40 text-white hover:bg-white/10 min-h-[44px]" :disabled="messaging" @click="message">{{ messaging ? 'Opening…' : 'Message' }}</button>
          </div>
          <p v-if="generalApply === 'applied'" class="text-sm text-white/90">You’ve applied for coaching. {{ coach.display_name }} will reply soon.</p>
          <p v-else-if="store.is_my_coach" class="text-sm text-white/90">{{ coach.display_name }} is your coach.</p>
        </div>
      </header>

      <section v-if="store.products.length" id="offers" aria-labelledby="offers-h" class="scroll-mt-16 flex flex-col gap-3">
        <h2 id="offers-h" class="font-display text-xl font-bold text-gray-900">{{ linked ? 'Your offer' : 'What’s on offer' }}</h2>
        <p v-if="route.params.offer && !linked" class="text-sm text-gray-700">The offer you were sent isn’t available any more. Here’s what {{ coach.display_name }} has now.</p>
        <div :class="['grid gap-4', shown.length > 1 && 'md:grid-cols-2']">
          <OfferCard v-for="p in shown" :key="p.id" :product="p" :open="store.open" :signed-in="authStore.isAuthenticated"
            :is-athlete="authStore.isAthlete" :is-owner="isOwner" @buy="buy(p)" @apply="apply(p)" />
        </div>
        <router-link v-if="linked && store.products.length > 1" :to="`/store/${coach.username}`" class="text-sm font-semibold text-summit-700 underline min-h-[44px] inline-flex items-center self-start">See everything {{ coach.display_name }} offers</router-link>
      </section>
      <p v-else class="text-sm text-gray-700 bg-white rounded-2xl border border-gray-200 p-6 text-center">{{ isOwner ? 'You have no live offers yet.' : 'Nothing for sale right now.' }}</p>

      <div v-if="video || coach.about || coach.bio || coach.qualifications || website" class="grid gap-6 md:grid-cols-2 items-start">
        <div v-if="video" :class="!(coach.about || coach.bio || coach.qualifications || website) && 'md:col-span-2'">
          <a v-if="video.kind === 'link'" :href="video.src" target="_blank" rel="noopener noreferrer" class="btn-secondary min-h-[44px]">Watch {{ coach.display_name }}’s video</a>
          <div v-else class="aspect-video rounded-2xl overflow-hidden bg-black">
            <iframe v-if="video.kind === 'embed'" :src="video.src" :title="`Video from ${coach.display_name}`" class="w-full h-full" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allow="encrypted-media; fullscreen; picture-in-picture"></iframe>
            <video v-else :src="video.src" controls playsinline preload="metadata" class="w-full h-full"></video>
          </div>
        </div>
        <section v-if="coach.about || coach.bio || coach.qualifications || website" aria-labelledby="about-h" class="bg-white rounded-2xl border border-gray-200 p-5 flex flex-col gap-3">
          <h2 id="about-h" class="font-display text-xl font-bold text-gray-900">About {{ coach.display_name }}</h2>
          <p v-if="coach.about || coach.bio" class="text-gray-800 whitespace-pre-line break-words">{{ coach.about || coach.bio }}</p>
          <div v-if="coach.qualifications">
            <h3 class="text-sm font-semibold text-gray-900">Qualifications</h3>
            <p class="text-sm text-gray-700 whitespace-pre-line break-words">{{ coach.qualifications }}</p>
          </div>
          <p class="flex flex-wrap gap-4 text-sm font-semibold">
            <a v-if="website" :href="website" target="_blank" rel="noopener noreferrer" class="text-summit-700 underline">Website</a>
            <router-link :to="`/@${coach.username}`" class="text-summit-700 underline">Posts from @{{ coach.username }}</router-link>
          </p>
        </section>
      </div>

      <section v-if="store.reviews.length" id="reviews" aria-labelledby="reviews-h" class="scroll-mt-16 flex flex-col gap-3">
        <h2 id="reviews-h" class="font-display text-xl font-bold text-gray-900">Reviews from buyers</h2>
        <ul class="grid gap-4 md:grid-cols-2">
          <li v-for="(r, i) in store.reviews" :key="i" class="bg-white rounded-2xl border border-gray-200 p-5 flex flex-col gap-2">
            <StarRating :value="r.rating" />
            <p v-if="r.body" class="text-gray-800 whitespace-pre-line break-words">{{ r.body }}</p>
            <p class="text-sm text-gray-600">{{ r.name }}, bought {{ r.product }}. {{ shortDate(r.created_at) }}</p>
          </li>
        </ul>
      </section>
    </template>

    <BuySheet v-if="buying && store" :product="buying" :username="coach.username" :coach-name="coach.display_name" @close="buying = null" />
    <ApplySheet v-if="applying && store" :coach-id="coach.id" :coach-name="coach.display_name" :product="applying.product" @close="applying = null" @sent="applied" />
  </div>
</template>
