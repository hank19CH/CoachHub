// What Stripe tells us about a store order, applied to our tables. Used by the webhook and by the
// storefront function (when the buyer comes back from checkout, or a coach refunds), so both do the same.
// Every step re-reads the object from Stripe, because events can arrive late, twice or out of order.

import type Stripe from 'https://esm.sh/stripe@17.7.0?target=deno'
import { applicationFeeCents, fulfilOrder, must, notify, revokeOrder, type Admin } from './storeFulfilment.ts'

const idOf = (x: string | { id: string } | null | undefined) => (typeof x === 'string' ? x : x?.id ?? null)

/** From API version 2025-03-31 the period end sits on the subscription's items. Read either. */
// deno-lint-ignore no-explicit-any
export function periodEndIso(sub: any): string | null {
  const ends = [sub?.current_period_end, ...(sub?.items?.data ?? []).map((i: any) => i?.current_period_end)]
    .filter((n): n is number => typeof n === 'number')
  return ends.length ? new Date(Math.max(...ends) * 1000).toISOString() : null
}
// deno-lint-ignore no-explicit-any
export function invoiceSubscriptionId(inv: any): string | null {
  return idOf(inv?.subscription ?? inv?.parent?.subscription_details?.subscription)
}

const LIVE: Record<string, string> = { active: 'active', trialing: 'active', past_due: 'past_due', unpaid: 'past_due', paused: 'past_due' }
const ENDED = new Set(['canceled', 'incomplete_expired'])

/** The order, only if it really belongs to the Stripe account the event came from. */
async function orderFor(admin: Admin, orderId: string | undefined, account: string) {
  if (!orderId) return null
  const order = await must(admin.from('store_orders').select('*').eq('id', orderId).maybeSingle(), 'order')
  if (order && order.stripe_account_id === account) return order
  console.warn(`no order ${orderId} on ${account}`)
  return null
}

/** Checkout finished: record the payment and deliver. */
export async function applyCheckout(stripe: Stripe, admin: Admin, account: string, sessionId: string): Promise<void> {
  const session = await stripe.checkout.sessions.retrieve(sessionId, {}, { stripeAccount: account })
  const order = await orderFor(admin, session.metadata?.order_id, account)
  if (!order || session.status !== 'complete' || session.payment_status === 'unpaid') return

  const subscriptionId = idOf(session.subscription)
  if (order.status === 'pending' || order.status === 'expired') {
    const sub = subscriptionId ? await stripe.subscriptions.retrieve(subscriptionId, {}, { stripeAccount: account }) : null
    await must(
      admin.from('store_orders').update({
        status: sub ? 'active' : 'paid',
        stripe_payment_intent_id: idOf(session.payment_intent),
        stripe_subscription_id: subscriptionId,
        stripe_customer_id: idOf(session.customer),
        current_period_end: periodEndIso(sub),
        updated_at: new Date().toISOString(),
      }).eq('id', order.id).in('status', ['pending', 'expired']),
      'mark paid',
    )
  } else if (!['paid', 'active', 'past_due'].includes(order.status)) {
    return // refunded or ended since
  }

  const invoiceId = idOf(session.invoice)
  if (subscriptionId && invoiceId) await applyInvoicePaid(stripe, admin, account, invoiceId)
  else if (!subscriptionId && session.payment_intent) {
    await must(
      admin.from('store_payments').upsert({
        order_id: order.id, coach_id: order.coach_id, buyer_id: order.buyer_id,
        amount_cents: session.amount_total ?? order.amount_cents, fee_cents: order.application_fee_cents,
        currency: order.currency, stripe_payment_intent_id: idOf(session.payment_intent),
      }, { onConflict: 'stripe_payment_intent_id', ignoreDuplicates: true }),
      'payment',
    )
  }
  await fulfilOrder(admin, order.id)
}

export async function applyCheckoutExpired(admin: Admin, account: string, session: Stripe.Checkout.Session): Promise<void> {
  const order = await orderFor(admin, session.metadata?.order_id, account)
  if (!order) return
  await must(admin.from('store_orders').update({ status: 'expired', updated_at: new Date().toISOString() }).eq('id', order.id).eq('status', 'pending'), 'expire')
}

/** A subscription payment went through: the first one or a renewal. */
export async function applyInvoicePaid(stripe: Stripe, admin: Admin, account: string, invoiceId: string): Promise<void> {
  // This SDK asks for its own API version, where the invoice still names its payment and subscription
  const invoice = await stripe.invoices.retrieve(invoiceId, {}, { stripeAccount: account })
  const subscriptionId = invoiceSubscriptionId(invoice)
  if (!subscriptionId || !invoice.amount_paid) return
  const sub = await stripe.subscriptions.retrieve(subscriptionId, {}, { stripeAccount: account })
  const order = await orderFor(admin, sub.metadata?.order_id, account)
  if (!order) return
  await must(
    admin.from('store_payments').upsert({
      order_id: order.id, coach_id: order.coach_id, buyer_id: order.buyer_id,
      amount_cents: invoice.amount_paid,
      fee_cents: invoice.application_fee_amount ?? applicationFeeCents(invoice.amount_paid),
      currency: invoice.currency,
      stripe_payment_intent_id: idOf(invoice.payment_intent),
      stripe_invoice_id: invoice.id,
      paid_at: new Date((invoice.status_transitions?.paid_at ?? invoice.created) * 1000).toISOString(),
    }, { onConflict: 'stripe_invoice_id', ignoreDuplicates: true }),
    'payment',
  )
}

/** A subscription renewed, lapsed, was cancelled or ended. */
export async function applySubscription(stripe: Stripe, admin: Admin, account: string, subscriptionId: string): Promise<void> {
  const sub = await stripe.subscriptions.retrieve(subscriptionId, {}, { stripeAccount: account })
  const order = await orderFor(admin, sub.metadata?.order_id, account)
  // Not paid yet: checkout.session.completed does the first step
  if (!order || !['active', 'past_due'].includes(order.status)) return
  const status = ENDED.has(sub.status) ? 'canceled' : LIVE[sub.status] ?? order.status

  // Undo access before saying it ended, so a failure here is tried again
  if (status === 'canceled') await revokeOrder(admin, order.id)
  const changed = await must(
    admin.from('store_orders').update({
      status,
      cancel_at_period_end: status !== 'canceled' && (sub.cancel_at_period_end || !!sub.cancel_at),
      current_period_end: periodEndIso(sub) ?? order.current_period_end,
      updated_at: new Date().toISOString(),
    }).eq('id', order.id).eq('status', order.status).select('id'),
    'subscription',
  )
  if (!changed.length || status === order.status) return

  const about = { entity_type: 'store_order', entity_id: order.id }
  if (status === 'past_due') {
    await notify(admin, {
      ...about, user_id: order.buyer_id, actor_id: order.coach_id, type: 'store_payment_failed',
      title: `Payment didn't go through: ${order.title}`, message: 'Update your card in Purchases to keep your place.', action_url: '/purchases',
    })
  }
  if (status === 'canceled') {
    const { data: buyer } = await admin.from('profiles').select('display_name').eq('id', order.buyer_id).maybeSingle()
    await notify(admin, {
      ...about, user_id: order.coach_id, actor_id: order.buyer_id, type: 'store_ended',
      title: `Subscription ended: ${order.title}`, message: `${buyer?.display_name ?? 'A client'} is no longer subscribed.`, action_url: '/coach/store',
    })
    await notify(admin, {
      ...about, user_id: order.buyer_id, actor_id: order.coach_id, type: 'store_ended',
      title: `Ended: ${order.title}`, message: 'You will not be charged again. Everything you finished is still yours.', action_url: '/purchases',
    })
  }
}

/** Money went back, from our Refund button or the coach's Stripe Dashboard. */
export async function applyRefund(stripe: Stripe, admin: Admin, account: string, chargeId: string): Promise<void> {
  const charge = await stripe.charges.retrieve(chargeId, {}, { stripeAccount: account })
  const intent = idOf(charge.payment_intent)
  if (!intent) return
  const payment = await must(
    admin.from('store_payments').select('*, order:store_orders(*)').eq('stripe_payment_intent_id', intent).maybeSingle(),
    'payment',
  )
  const order = payment?.order
  if (!order || order.stripe_account_id !== account) return
  // Our Refund button gives our fee back; a refund made in the coach's Stripe Dashboard doesn't. Ask what we really kept.
  const feeId = idOf(charge.application_fee)
  const fee = feeId ? await stripe.applicationFees.retrieve(feeId) : null
  await must(
    admin.from('store_payments').update({
      refunded_cents: charge.amount_refunded,
      ...(fee ? { fee_cents: fee.amount - fee.amount_refunded } : {}),
    }).eq('id', payment.id),
    'refund',
  )

  // Part refunds keep access, and refunding one month doesn't end a subscription: that is a separate choice
  if (!charge.refunded || order.stripe_subscription_id || order.status === 'refunded') return
  await revokeOrder(admin, order.id)
  const changed = await must(
    admin.from('store_orders').update({ status: 'refunded', updated_at: new Date().toISOString() }).eq('id', order.id).neq('status', 'refunded').select('id'),
    'refund',
  )
  if (!changed.length) return // the webhook and the Refund button both get here
  await notify(admin, {
    user_id: order.buyer_id, actor_id: order.coach_id, type: 'store_refunded', entity_type: 'store_order', entity_id: order.id,
    title: `Refunded: ${order.title}`, message: 'The money is on its way back to your card. Banks usually take 5 to 10 days.', action_url: '/purchases',
  })
}
