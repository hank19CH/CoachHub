/**
 * Storefront: coaches sell programs, one-off services, coaching and squad memberships, and athletes
 * find a coach, apply and buy. Payments are direct charges on the coach's own Stripe account; CoachHub
 * keeps a fee. Everything that touches Stripe goes through the `storefront` Edge Function.
 */
import { supabase } from '@/lib/supabase'
import type {
  ApplicationStatus, CoachApplication, CoachPayoutAccount, StoreCurrency, StoreInterval, StoreOrder, StorePayment, StoreProduct, StoreProductKind, StoreReview,
} from '@/types/database'
import { addDays, nextMonday } from '../../supabase/functions/_shared/planDelivery'

export const PLATFORM_FEE_PERCENT = 10 // keep in step with supabase/functions/_shared/storeFulfilment.ts

export const KIND_LABELS: Record<StoreProductKind, { name: string; coach: string; example: string }> = {
  program: { name: 'Program', coach: 'One payment. The whole plan lands on the buyer’s calendar. They don’t use a seat, and their results stay private.', example: 'e.g. 8-week strength base' },
  service: { name: 'One-off service', coach: 'One payment for a job you do once, such as a video review or a consultation. It goes on your to-do list.', example: 'e.g. Technique video review' },
  coaching: { name: 'Coaching', coach: 'Repeating payment. The buyer joins your roster and you write their training. Uses a seat.', example: 'e.g. Online coaching' },
  squad: { name: 'Squad', coach: 'Repeating payment. The buyer joins one of your groups and gets what you send the group. Uses a seat.', example: 'e.g. Tuesday night squad' },
}
export const KINDS = Object.keys(KIND_LABELS) as StoreProductKind[]
export const isRecurring = (kind: StoreProductKind) => kind === 'coaching' || kind === 'squad'

export const CURRENCIES: StoreCurrency[] = ['aud', 'nzd', 'usd', 'gbp', 'eur', 'cad']

export function formatMoney(cents: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency', currency: currency.toUpperCase(), minimumFractionDigits: cents % 100 ? 2 : 0,
    }).format(cents / 100)
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency.toUpperCase()}`
  }
}

export function priceLabel(p: { price_cents: number; currency: string; billing_interval: string | null }): string {
  const money = formatMoney(p.price_cents, p.currency)
  return p.billing_interval ? `${money} a ${p.billing_interval}` : money
}

/** "49", "49.50" or "49,50" → cents. NaN when it isn't a price. */
export function parsePrice(text: string): number {
  const t = text.trim().replace(',', '.')
  return /^\d+(\.\d{1,2})?$/.test(t) ? Math.round(parseFloat(t) * 100) : NaN
}

/** Mondays a program can start on. Early in the week, the current week is still an option. */
export function startWeeks(today = new Date(), count = 8): { value: string; label: string }[] {
  const next = nextMonday(today)
  const first = [2, 3].includes(today.getDay()) ? addDays(next, -7) : next
  return Array.from({ length: count }, (_, i) => {
    const value = addDays(first, i * 7)
    const [y, m, d] = value.split('-').map(Number)
    const date = new Date(y!, m! - 1, d!).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
    return { value, label: value < next ? `This week (from ${date})` : date }
  })
}

// ─── Errors people can act on ───────────────────────────────────────
const MESSAGES: Record<string, string> = {
  SEAT_LIMIT_REACHED: 'Your roster is full. Upgrade in Billing, or make room, then accept them.',
  ALREADY_APPLIED: 'You have already applied. The coach will get back to you.',
  ALREADY_COACHED: 'You already train with this coach.',
  NOT_ACCEPTING: 'This coach isn’t taking applications right now.',
  ATHLETES_ONLY: 'You need an athlete account to apply.',
  TOO_MANY_APPLICATIONS: 'You have sent a lot of applications today. Try again tomorrow.',
  NOT_PENDING: 'This application has already been answered or withdrawn.',
  CANNOT_REVIEW: 'You can review this once it has been delivered.',
}
export function storeError(e: unknown, fallback: string): string {
  const text = e instanceof Error ? e.message : ''
  const known = Object.keys(MESSAGES).find(k => text.includes(k))
  return known ? MESSAGES[known]! : text || fallback
}

const table = (name: string) => supabase.from(name as any) as any
async function run<T>(query: PromiseLike<{ data: any; error: any }>): Promise<T> {
  const { data, error } = await query
  if (error) throw new Error(error.message)
  return data as T
}
const rpc = <T>(name: string, args: Record<string, unknown>) => run<T>((supabase as any).rpc(name, args))

// ─── Edge Function calls ────────────────────────────────────────────
async function callStorefront<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('storefront', { body })
  if (error) {
    // Non-2xx: the function's JSON { error } is on the response
    const parsed = await Promise.resolve((error as any).context?.json?.()).catch(() => null)
    throw new Error(parsed?.error ?? 'Could not reach the payment service. Check your connection and try again.')
  }
  if (data?.error) throw new Error(data.error)
  return data as T
}

// ─── Coach: payouts ─────────────────────────────────────────────────
export const getPayoutAccount = (coachId: string) =>
  run<CoachPayoutAccount | null>(table('coach_payout_accounts').select('*').eq('coach_id', coachId).maybeSingle())

export async function refreshPayoutStatus(): Promise<CoachPayoutAccount | null> {
  return (await callStorefront<{ account: CoachPayoutAccount | null }>({ action: 'connect_status' })).account
}

/** Returns the Stripe onboarding URL; the caller redirects to it. */
export async function startPayoutOnboarding(country: string, username: string): Promise<string> {
  const { url } = await callStorefront<{ url: string }>({
    action: 'connect_onboard',
    country,
    pageUrl: storeUrl(username),
    returnUrl: `${window.location.origin}/coach/store?payouts=return`,
    refreshUrl: `${window.location.origin}/coach/store?payouts=refresh`,
  })
  return url
}

export const storeUrl = (username: string) => `${window.location.origin}/store/${encodeURIComponent(username)}`

// ─── Coach: products ────────────────────────────────────────────────
export type ProductDraft = Pick<StoreProduct,
  'kind' | 'title' | 'price_cents' | 'currency' | 'billing_interval' | 'plan_id' | 'group_id' | 'is_published' | 'requires_application' | 'max_active' | 'turnaround_days'
> & { id?: string; description: string; buyer_question: string }

export const listMyProducts = (coachId: string) =>
  run<StoreProduct[]>(table('store_products').select('*').eq('coach_id', coachId).order('sort_order').order('created_at'))

export function validateDraft(d: ProductDraft): string | null {
  if (!d.title.trim()) return 'Give it a name.'
  if (!Number.isFinite(d.price_cents)) return 'Enter a price, such as 49 or 49.50.'
  if (d.price_cents < 100) return 'The price must be at least 1.00.'
  if (d.price_cents > 1_000_000) return 'The price must be 10,000 or less.'
  if (isRecurring(d.kind) && !d.billing_interval) return 'Choose weekly or monthly billing.'
  if (d.max_active !== null && !(Number.isInteger(d.max_active) && d.max_active >= 1 && d.max_active <= 1000)) return 'Spots must be a whole number, or empty for no limit.'
  if (d.turnaround_days !== null && !(Number.isInteger(d.turnaround_days) && d.turnaround_days >= 1 && d.turnaround_days <= 90)) return 'Days to deliver must be between 1 and 90, or empty.'
  if (d.is_published && d.kind === 'program' && !d.plan_id) return 'Pick the plan this program delivers.'
  if (d.is_published && d.kind === 'squad' && !d.group_id) return 'Pick the group buyers join.'
  return null
}

/** How much training a plan holds, so an empty one can't be sold. */
export async function planSize(planId: string): Promise<{ weeks: number; sessions: number }> {
  const blocks = await run<any[]>(table('training_blocks').select('block_weeks(plan_sessions(id))').eq('plan_id', planId))
  const weeks = blocks.flatMap(b => b.block_weeks)
  return { weeks: weeks.length, sessions: weeks.reduce((n, w) => n + w.plan_sessions.length, 0) }
}

export async function saveProduct(coachId: string, d: ProductDraft): Promise<StoreProduct> {
  const problem = validateDraft(d)
  if (problem) throw new Error(problem)
  const recurring = isRecurring(d.kind)
  const row = {
    kind: d.kind,
    title: d.title.trim(),
    description: d.description.trim() || null,
    price_cents: d.price_cents,
    currency: d.currency,
    billing_interval: recurring ? d.billing_interval : null,
    plan_id: d.kind === 'program' || d.kind === 'coaching' ? d.plan_id : null,
    group_id: d.kind === 'squad' ? d.group_id : null,
    requires_application: recurring && d.requires_application,
    max_active: recurring ? d.max_active : null,
    turnaround_days: d.kind === 'service' ? d.turnaround_days : null,
    buyer_question: d.kind === 'service' ? d.buyer_question.trim() || null : null,
    is_published: d.is_published,
    updated_at: new Date().toISOString(),
  }
  return run<StoreProduct>(
    (d.id
      ? table('store_products').update(row).eq('id', d.id).eq('coach_id', coachId)
      : table('store_products').insert({ ...row, coach_id: coachId })
    ).select('*').single(),
  )
}

export const deleteProduct = (id: string) => run<null>(table('store_products').delete().eq('id', id))

// ─── Coach: the page itself ─────────────────────────────────────────
export interface CoachPage {
  store_headline: string | null
  store_about: string | null
  store_video_url: string | null
  accepts_athletes: boolean
}
export const getCoachPage = (coachId: string) =>
  run<CoachPage | null>(table('coach_profiles').select('store_headline, store_about, store_video_url, accepts_athletes').eq('id', coachId).maybeSingle())
export const saveCoachPage = (coachId: string, page: CoachPage) =>
  run<null>(table('coach_profiles').update({
    store_headline: page.store_headline?.trim() || null,
    store_about: page.store_about?.trim() || null,
    store_video_url: page.store_video_url?.trim() || null,
    accepts_athletes: page.accepts_athletes,
  }).eq('id', coachId))

// ─── Coach: sales, clients and jobs ─────────────────────────────────
type Person = { id: string; display_name: string; username: string; avatar_url: string | null } | null
export type SaleRow = StoreOrder & { buyer: Person }
export type PaymentRow = StorePayment & { order: { title: string; kind: StoreProductKind } | null; buyer: Person }

const PERSON = 'id, display_name, username, avatar_url'

/** Clients who are paying now, and one-off services still to do or recently done. */
export const listOpenSales = (coachId: string) =>
  run<SaleRow[]>(
    table('store_orders').select(`*, buyer:profiles!store_orders_buyer_id_fkey(${PERSON})`).eq('coach_id', coachId)
      .or('status.in.(active,past_due),and(kind.eq.service,status.eq.paid,delivered_at.is.null)')
      .order('created_at', { ascending: false }).limit(1000),
  )

export async function listPayments(coachId: string): Promise<PaymentRow[]> {
  // Supabase answers 1,000 rows at most; the totals need them all
  const rows: PaymentRow[] = []
  for (let from = 0; ; from += 1000) {
    const page = await run<PaymentRow[]>(
      table('store_payments').select(`*, order:store_orders(title, kind), buyer:profiles!store_payments_buyer_id_fkey(${PERSON})`)
        .eq('coach_id', coachId).order('paid_at', { ascending: false }).order('id').range(from, from + 999),
    )
    rows.push(...page)
    if (page.length < 1000) return rows
  }
}

export interface Totals { currency: string; gross: number; refunded: number; fee: number; net: number }
/** Money in, per currency, optionally only since a date. Net is before Stripe's own processing fee. */
export function sumPayments(payments: Pick<StorePayment, 'amount_cents' | 'refunded_cents' | 'fee_cents' | 'currency' | 'paid_at'>[], since?: Date): Totals[] {
  const by = new Map<string, Totals>()
  for (const p of payments) {
    if (since && new Date(p.paid_at) < since) continue
    const t = by.get(p.currency) ?? { currency: p.currency, gross: 0, refunded: 0, fee: 0, net: 0 }
    t.gross += p.amount_cents
    t.refunded += p.refunded_cents
    t.fee += p.fee_cents
    t.net = t.gross - t.refunded - t.fee
    by.set(p.currency, t)
  }
  return [...by.values()]
}

/** What current subscriptions bring in over an average month, leaving out ones that are ending or behind. */
export function monthlyRecurring(orders: Pick<StoreOrder, 'status' | 'amount_cents' | 'currency' | 'billing_interval' | 'cancel_at_period_end'>[]) {
  const by = new Map<string, number>()
  for (const o of orders) {
    if (o.status !== 'active' || o.cancel_at_period_end || !o.billing_interval) continue
    by.set(o.currency, (by.get(o.currency) ?? 0) + (o.billing_interval === 'week' ? (o.amount_cents * 52) / 12 : o.amount_cents))
  }
  return [...by].map(([currency, cents]) => ({ currency, cents: Math.round(cents) }))
}

export const markDelivered = (orderId: string) => rpc<null>('mark_order_delivered', { p_order_id: orderId })
export const refundPayment = (paymentId: string) => callStorefront<{ ok: true }>({ action: 'refund', paymentId })

// ─── Applications ───────────────────────────────────────────────────
export type ApplicationRow = CoachApplication & { product: { title: string } | null; athlete: Person }
export const listApplications = (coachId: string) =>
  run<ApplicationRow[]>(
    table('coach_applications').select(`*, product:store_products(title), athlete:profiles!coach_applications_athlete_id_fkey(${PERSON})`)
      .eq('coach_id', coachId).eq('status', 'pending').order('created_at'),
  )
export const decideApplication = (id: string, accept: boolean, reply: string) =>
  rpc<null>('decide_application', { p_id: id, p_accept: accept, p_reply: reply || null })
export const applyToCoach = (coachId: string, productId: string | null, message: string) =>
  rpc<string>('apply_to_coach', { p_coach_id: coachId, p_product_id: productId, p_message: message })
export type MyApplicationRow = CoachApplication & { product: { title: string } | null; coach: Person }
export const listMyApplications = (athleteId: string) =>
  run<MyApplicationRow[]>(
    table('coach_applications').select(`*, product:store_products(title), coach:profiles!coach_applications_coach_id_fkey(${PERSON})`)
      .eq('athlete_id', athleteId).neq('status', 'withdrawn').order('created_at', { ascending: false }).limit(20),
  )
export const withdrawApplication = (id: string) => rpc<null>('withdraw_application', { p_id: id })

// ─── Public coach page ──────────────────────────────────────────────
export type PublicProduct = Omit<StoreProduct, 'plan_id' | 'group_id'> & {
  weeks: number
  sessions: number
  spots_left: number | null
  /** Subscribed now, or already bought this program */
  mine: boolean
  application: ApplicationStatus | null
}
export interface Storefront {
  coach: {
    id: string; username: string; display_name: string; avatar_url: string | null; bio: string | null
    headline: string | null; about: string | null; video_url: string | null
    qualifications: string | null; experience_years: number | null; location: string | null; website_url: string | null
    specialties: string[]; sports: string[]; accepts_athletes: boolean
  }
  open: boolean
  is_my_coach: boolean
  products: PublicProduct[]
  application: ApplicationStatus | null
  rating: number | null
  review_count: number
  reviews: { rating: number; body: string | null; created_at: string; product: string; name: string }[]
}
export const getStorefront = (username: string) => rpc<Storefront | null>('get_storefront', { p_username: username })

export interface CoachResult {
  id: string; username: string; display_name: string; avatar_url: string | null; headline: string | null; location: string | null
  experience_years: number | null; specialties: string[]; sports: string[]; accepts_athletes: boolean; rating: number | null; review_count: number
  from_price_cents: number | null; from_currency: string | null; from_interval: string | null
}
export const COACHES_PER_PAGE = 20
export const findCoaches = (search: string, sportId: string | null, offset = 0) =>
  rpc<CoachResult[]>('find_coaches', { p_search: search || null, p_sport_id: sportId, p_limit: COACHES_PER_PAGE, p_offset: offset })

/** Returns the Stripe Checkout URL; the caller redirects to it. */
export async function startCheckout(productId: string, username: string, extra: { startDate?: string; answer?: string }): Promise<string> {
  const base = storeUrl(username)
  const { url } = await callStorefront<{ url: string }>({
    action: 'checkout', productId, ...extra, successUrl: `${base}?purchase=success`, cancelUrl: `${base}?purchase=cancelled`,
  })
  return url
}
export const confirmOrder = (orderId: string) =>
  callStorefront<{ status: StoreOrder['status']; fulfilled: boolean; kind: StoreProductKind; title: string }>({ action: 'confirm', orderId })

// ─── Buyer: purchases ───────────────────────────────────────────────
export type PurchaseRow = StoreOrder & { coach: Person; review: StoreReview | null }

export async function listPurchases(buyerId: string): Promise<PurchaseRow[]> {
  const rows = await run<any[]>(
    table('store_orders').select(`*, coach:profiles!store_orders_coach_id_fkey(${PERSON}), review:store_reviews(*)`)
      .eq('buyer_id', buyerId).not('status', 'in', '(pending,expired)').order('created_at', { ascending: false }),
  )
  return rows.map(r => ({ ...r, review: Array.isArray(r.review) ? r.review[0] ?? null : r.review }))
}

export const canReview = (o: Pick<StoreOrder, 'status' | 'kind' | 'fulfilled_at' | 'delivered_at'>) =>
  !!o.fulfilled_at && ['paid', 'active', 'past_due', 'canceled'].includes(o.status) && (o.kind !== 'service' || !!o.delivered_at)
export const leaveReview = (orderId: string, rating: number, body: string) =>
  rpc<null>('leave_store_review', { p_order_id: orderId, p_rating: rating, p_body: body })

export const cancelSubscription = (orderId: string) => callStorefront<{ ok: true }>({ action: 'cancel', orderId })
export const resumeSubscription = (orderId: string) => callStorefront<{ ok: true }>({ action: 'resume', orderId })
export async function openCardPage(orderId: string): Promise<string> {
  return (await callStorefront<{ url: string }>({ action: 'manage', orderId, returnUrl: `${window.location.origin}/purchases` })).url
}

const GOOD = 'bg-emerald-100 text-emerald-800'
const WAIT = 'bg-amber-100 text-amber-800'
const OVER = 'bg-gray-100 text-gray-700'
export function orderStatus(o: Pick<StoreOrder, 'status' | 'kind' | 'delivered_at' | 'cancel_at_period_end'>): { label: string; tone: string } {
  if (o.status === 'paid' && o.kind === 'service') return o.delivered_at ? { label: 'Done', tone: GOOD } : { label: 'In progress', tone: WAIT }
  if (o.status === 'paid') return { label: 'Paid', tone: GOOD }
  if (o.status === 'active') return o.cancel_at_period_end ? { label: 'Ending', tone: WAIT } : { label: 'Active', tone: GOOD }
  if (o.status === 'past_due') return { label: 'Payment due', tone: 'bg-red-100 text-red-800' }
  if (o.status === 'refunded') return { label: 'Refunded', tone: OVER }
  return { label: 'Ended', tone: OVER }
}

/** YYYY-MM-DD or a timestamp as "5 Jan 2027" */
export function shortDate(value: string): string {
  const local = /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00` : value
  return new Date(local).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}

// ─── "Come back here after sign-up" (from a coach page while signed out) ──
const RETURN_KEY = 'coachhub:return-to'
export function rememberReturnTo(path: string) {
  try { sessionStorage.setItem(RETURN_KEY, path) } catch { /* storage unavailable */ }
}
export function takeReturnTo(): string | null {
  try {
    const v = sessionStorage.getItem(RETURN_KEY)
    sessionStorage.removeItem(RETURN_KEY)
    return v && /^\/(?![/\\])/.test(v) ? v : null
  } catch {
    return null
  }
}
