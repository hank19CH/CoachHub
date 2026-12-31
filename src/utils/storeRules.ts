/** The storefront's prices, dates, totals and checks: plain functions, no database. */
import type { StoreCurrency, StoreOrder, StorePayment, StoreProduct, StoreProductKind } from '@/types/database'
import { addDays, nextMonday } from '../../supabase/functions/_shared/planDelivery'

export const PLATFORM_FEE_PERCENT = 10 // keep in step with supabase/functions/_shared/storeFulfilment.ts

export const KIND_LABELS: Record<StoreProductKind, { name: string; coach: string; example: string }> = {
  program: { name: 'Program', coach: 'One payment. The whole plan lands on the buyer’s calendar. Unless you add them to your roster below, they don’t use a seat and their results stay private.', example: 'e.g. 8-week strength base' },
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

export type ProductDraft = Pick<StoreProduct,
  'kind' | 'title' | 'price_cents' | 'currency' | 'billing_interval' | 'plan_id' | 'group_id' | 'is_published' | 'requires_application' | 'joins_roster' | 'max_active' | 'turnaround_days'
> & { id?: string; description: string; buyer_question: string }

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
