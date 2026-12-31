// Supabase Edge Function: storefront
// Coach storefront on Stripe Connect. Buyers pay the coach's own Stripe account (direct charges) and
// CoachHub takes an application fee. verify_jwt = false (see config.toml): the caller's token is
// checked here with auth.getUser().
//
// POST { action, ... }
//   connect_onboard { returnUrl, refreshUrl, country?, pageUrl? } → { url }     coach: start or continue Stripe setup
//   connect_status  {}                                      → { account }       coach: refresh payout status
//   checkout  { productId, successUrl, cancelUrl, startDate?, answer? } → { url }  buyer
//   confirm   { orderId }             → { status, fulfilled }  buyer, back from checkout: finish the order now
//   cancel    { orderId }             → { ok }   buyer or coach: stop at the end of the paid period
//   resume    { orderId }             → { ok }   buyer: undo that before it ends
//   manage    { orderId, returnUrl }  → { url }  buyer: Stripe page to change card and see invoices
//   refund    { paymentId }           → { ok }   coach: send one payment back in full, with our fee
//
// Secrets: STRIPE_SECRET_KEY, SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY

import { createClient } from 'jsr:@supabase/supabase-js@2'
import Stripe from 'https://esm.sh/stripe@17.7.0?target=deno'
import { json, corsPreflightResponse } from '../_shared/cors.ts'
import { applyCheckout, applyRefund, applySubscription } from '../_shared/storeEvents.ts'
import { addDays, isoDate } from '../_shared/planDelivery.ts'
import { applicationFeeCents, isRecurring, must, notify, PLATFORM_FEE_PERCENT, programStart } from '../_shared/storeFulfilment.ts'

const STRIPE_SECRET_KEY = Deno.env.get('STRIPE_SECRET_KEY')

// Countries a coach can onboard from (Stripe Connect, card payments). AU first for the beta.
const COUNTRIES = new Set(['AU', 'NZ', 'US', 'GB', 'CA', 'IE'])

function safeUrl(u: unknown): string | null {
  if (typeof u !== 'string') return null
  try {
    const url = new URL(u)
    return url.protocol === 'https:' || url.hostname === 'localhost' ? url.toString() : null
  } catch {
    return null
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return corsPreflightResponse()
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return json({ error: 'Missing authorization header' }, 401)

    const userClient = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_ANON_KEY') ?? '', {
      global: { headers: { Authorization: authHeader } },
    })
    const { data: { user }, error: userError } = await userClient.auth.getUser()
    if (userError || !user) return json({ error: 'Unauthorized' }, 401)

    if (!STRIPE_SECRET_KEY) return json({ error: 'Stripe not configured' }, 500)
    const stripe = new Stripe(STRIPE_SECRET_KEY)
    const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '')

    const body = await req.json().catch(() => ({}))
    const action = body?.action

    // ── Coach: payouts onboarding ───────────────────────────────────
    if (action === 'connect_onboard' || action === 'connect_status') {
      const { data: profile } = await admin.from('profiles').select('user_type').eq('id', user.id).single()
      if (profile?.user_type !== 'coach') return json({ error: 'Only coaches can set up payouts' }, 403)

      let { data: payout } = await admin.from('coach_payout_accounts').select('*').eq('coach_id', user.id).maybeSingle()

      if (action === 'connect_status') {
        if (!payout) return json({ account: null })
        const acct = await stripe.accounts.retrieve(payout.stripe_account_id)
        const update = {
          charges_enabled: acct.charges_enabled,
          payouts_enabled: acct.payouts_enabled,
          details_submitted: acct.details_submitted,
          country: acct.country,
          default_currency: acct.default_currency,
          updated_at: new Date().toISOString(),
        }
        await admin.from('coach_payout_accounts').update(update).eq('coach_id', user.id)
        return json({ account: { ...payout, ...update } })
      }

      const returnUrl = safeUrl(body.returnUrl)
      const refreshUrl = safeUrl(body.refreshUrl)
      if (!returnUrl || !refreshUrl) return json({ error: 'Invalid return URL' }, 400)

      if (!payout) {
        const country = COUNTRIES.has(String(body.country ?? 'AU').toUpperCase()) ? String(body.country ?? 'AU').toUpperCase() : 'AU'
        // Standard-equivalent account: Stripe handles risk + verification, the coach pays
        // Stripe's processing fees and gets the full Stripe Dashboard (best fit for direct charges).
        const acct = await stripe.accounts.create({
          country,
          email: user.email,
          controller: {
            losses: { payments: 'stripe' },
            fees: { payer: 'account' },
            requirement_collection: 'stripe',
            stripe_dashboard: { type: 'full' },
          },
          business_profile: {
            product_description: 'Coaching and training programs sold online',
            // Stripe asks for a website; the coach's page here will do
            ...(safeUrl(body.pageUrl)?.startsWith('https:') ? { url: safeUrl(body.pageUrl)! } : {}),
          },
          metadata: { supabase_user_id: user.id },
        })
        const { data: inserted, error: insErr } = await admin
          .from('coach_payout_accounts')
          .insert({ coach_id: user.id, stripe_account_id: acct.id, country: acct.country, default_currency: acct.default_currency })
          .select('*')
          .single()
        if (insErr) {
          // Lost a race with a second click: use whichever row won
          const { data: existing } = await admin.from('coach_payout_accounts').select('*').eq('coach_id', user.id).maybeSingle()
          if (!existing) throw insErr
          payout = existing
        } else {
          payout = inserted
        }
      }

      const link = await stripe.accountLinks.create({
        account: payout!.stripe_account_id,
        refresh_url: refreshUrl,
        return_url: returnUrl,
        type: 'account_onboarding',
      })
      return json({ url: link.url })
    }

    // ── Buyer: checkout ─────────────────────────────────────────────
    if (action === 'checkout') {
      const successUrl = safeUrl(body.successUrl)
      const cancelUrl = safeUrl(body.cancelUrl)
      if (!successUrl || !cancelUrl) return json({ error: 'Invalid return URL' }, 400)

      const product = await must(
        admin.from('store_products').select('*').eq('id', body.productId).eq('is_published', true).maybeSingle(), 'product')
      if (!product) return json({ error: 'This is no longer for sale' }, 404)
      if (product.coach_id === user.id) return json({ error: "You can't buy your own product" }, 400)
      const blocks = await must(
        admin.from('blocks').select('blocker_id').or(
          `and(blocker_id.eq.${user.id},blocked_id.eq.${product.coach_id}),and(blocker_id.eq.${product.coach_id},blocked_id.eq.${user.id})`), 'blocks')
      if (blocks.length) return json({ error: 'This is no longer for sale' }, 404)

      const recurring = isRecurring(product.kind)
      if (product.kind !== 'service') {
        const buyer = await must(admin.from('profiles').select('user_type').eq('id', user.id).maybeSingle(), 'buyer')
        if (buyer?.user_type !== 'athlete') return json({ error: 'Training is delivered to athlete accounts, so you need one to buy this' }, 403)
      }

      const payout = await must(admin.from('coach_payout_accounts').select('*').eq('coach_id', product.coach_id).maybeSingle(), 'payouts')
      if (!payout?.charges_enabled) return json({ error: "This coach isn't taking payments yet" }, 409)

      if (recurring) {
        const mine = await must(
          admin.from('store_orders').select('id').eq('product_id', product.id).eq('buyer_id', user.id).in('status', ['active', 'past_due']), 'subscriptions')
        if (mine.length) return json({ error: 'You already have this subscription' }, 409)

        if (product.requires_application) {
          const accepted = await must(
            admin.from('coach_applications').select('id').eq('product_id', product.id).eq('athlete_id', user.id).eq('status', 'accepted').limit(1), 'application')
          if (!accepted.length) return json({ error: 'This coach asks you to apply first' }, 403)
        }
        if (product.max_active) {
          const left = await must(admin.rpc('store_spots_left', { p_product_id: product.id }), 'spots')
          if (left === 0) return json({ error: 'All spots are taken right now' }, 409)
        }
      }

      if (recurring || product.joins_roster) {
        // Joining the roster uses one of the coach's seats, unless they are on it already
        const link = await must(
          admin.from('coach_athletes').select('status').eq('coach_id', product.coach_id).eq('athlete_id', user.id).maybeSingle(), 'roster')
        if (link?.status !== 'active' && (await must(admin.rpc('can_add_athlete', { p_coach_id: product.coach_id }), 'seats')) === false) {
          await notify(admin, {
            user_id: product.coach_id, type: 'store_seats_full', title: 'A buyer was turned away',
            message: `Someone tried to buy ${product.title}, but your roster is full. Upgrade to add more athletes.`, action_url: '/coach/billing',
          })
          return json({ error: "This coach's roster is full right now. They've been told." }, 409)
        }
      }

      if (product.kind === 'program') {
        const plan = product.plan_id && await must(
          admin.from('plans').select('training_blocks(block_weeks(plan_sessions(id)))').eq('id', product.plan_id).maybeSingle(), 'plan')
        // deno-lint-ignore no-explicit-any
        const sessions = (plan?.training_blocks ?? []).flatMap((b: any) => b.block_weeks.flatMap((w: any) => w.plan_sessions))
        if (!sessions.length) return json({ error: "This program isn't ready yet. Ask the coach about it." }, 409)
      }

      const answer = typeof body.answer === 'string' ? body.answer.trim().slice(0, 2000) : ''
      if (product.kind === 'service' && product.buyer_question && !answer) return json({ error: 'Answer the coach’s question first' }, 400)

      const fee = applicationFeeCents(product.price_cents)
      const order = await must(
        admin.from('store_orders').insert({
          product_id: product.id,
          coach_id: product.coach_id,
          buyer_id: user.id,
          kind: product.kind,
          title: product.title,
          amount_cents: product.price_cents,
          currency: product.currency,
          billing_interval: product.billing_interval,
          application_fee_cents: fee,
          stripe_account_id: payout.stripe_account_id,
          plan_id: product.plan_id,
          group_id: product.group_id,
          joins_roster: product.joins_roster,
          start_date: product.kind === 'program' ? programStart(body.startDate) : null,
          ...(product.kind === 'service'
            ? {
              question: product.buyer_question, answer: answer || null,
              due_date: product.turnaround_days ? addDays(isoDate(new Date()), product.turnaround_days) : null,
            }
            : {}),
        }).select('id').single(), 'order')

      const metadata = { order_id: order.id, product_id: product.id, buyer_id: user.id, coach_id: product.coach_id }
      const success = new URL(successUrl)
      success.searchParams.set('order', order.id)
      // Direct charge: the session lives on the coach's connected account
      const session = await stripe.checkout.sessions.create({
        mode: recurring ? 'subscription' : 'payment',
        line_items: [{
          quantity: 1,
          price_data: {
            currency: product.currency,
            unit_amount: product.price_cents,
            product_data: { name: product.title, ...(product.description ? { description: product.description.slice(0, 500) } : {}) },
            ...(recurring ? { recurring: { interval: product.billing_interval as 'week' | 'month' } } : {}),
          },
        }],
        success_url: success.toString(),
        cancel_url: cancelUrl,
        customer_email: user.email,
        client_reference_id: user.id,
        expires_at: Math.floor(Date.now() / 1000) + 60 * 60,
        metadata,
        ...(recurring
          ? { subscription_data: { application_fee_percent: PLATFORM_FEE_PERCENT, metadata } }
          : { payment_intent_data: { application_fee_amount: fee, receipt_email: user.email, metadata } }),
      }, { stripeAccount: payout.stripe_account_id })
      await must(admin.from('store_orders').update({ stripe_checkout_session_id: session.id }).eq('id', order.id), 'order')
      return json({ url: session.url })
    }

    // ── Buyer, back from checkout: don't make them wait for the webhook ─
    if (action === 'confirm') {
      const read = () => must(admin.from('store_orders').select('*').eq('id', body.orderId).eq('buyer_id', user.id).maybeSingle(), 'order')
      let order = await read()
      if (!order) return json({ error: 'Order not found' }, 404)
      if (!order.fulfilled_at && order.stripe_checkout_session_id) {
        try {
          await applyCheckout(stripe, admin, order.stripe_account_id, order.stripe_checkout_session_id)
        } catch (e) {
          console.error('confirm:', e) // the webhook may be doing it right now, and tries again if not
        }
        order = await read()
      }
      return json({ status: order.status, fulfilled: !!order.fulfilled_at, kind: order.kind, title: order.title })
    }

    // ── Subscriptions: stop, undo, change card ──────────────────────
    if (action === 'cancel' || action === 'resume' || action === 'manage') {
      const order = await must(admin.from('store_orders').select('*').eq('id', body.orderId).maybeSingle(), 'order')
      const isBuyer = order?.buyer_id === user.id
      const isCoach = order?.coach_id === user.id
      if (!order || !(isBuyer || (isCoach && action === 'cancel'))) return json({ error: 'Order not found' }, 404)
      const onAccount = { stripeAccount: order.stripe_account_id }
      if (!order.stripe_subscription_id) return json({ error: 'This purchase is not a subscription' }, 400)

      if (action === 'manage') {
        const returnUrl = safeUrl(body.returnUrl)
        if (!returnUrl) return json({ error: 'Invalid return URL' }, 400)
        if (!order.stripe_customer_id) return json({ error: 'No saved card for this purchase' }, 400)
        const payout = await must(admin.from('coach_payout_accounts').select('coach_id, portal_configuration_id').eq('coach_id', order.coach_id).maybeSingle(), 'payouts')
        let configuration = payout?.portal_configuration_id
        if (!configuration) {
          // Card and invoices only: cancelling happens in the app, where we explain what ends when
          configuration = (await stripe.billingPortal.configurations.create({
            features: { payment_method_update: { enabled: true }, invoice_history: { enabled: true } },
          }, onAccount)).id
          await must(admin.from('coach_payout_accounts').update({ portal_configuration_id: configuration }).eq('coach_id', order.coach_id), 'payouts')
        }
        const portal = await stripe.billingPortal.sessions.create({ customer: order.stripe_customer_id, return_url: returnUrl, configuration }, onAccount)
        return json({ url: portal.url })
      }

      if (!['active', 'past_due'].includes(order.status)) return json({ error: 'This subscription has already ended' }, 409)
      if (action === 'resume' && order.ended_by_coach) return json({ error: 'Your coach ended this subscription. Message them if you want to carry on.' }, 409)
      if (action === 'cancel' && order.status === 'past_due') {
        // Nothing paid for is left to use, so end it now rather than keep retrying the card
        await stripe.subscriptions.cancel(order.stripe_subscription_id, {}, onAccount)
      } else {
        await stripe.subscriptions.update(order.stripe_subscription_id, { cancel_at_period_end: action === 'cancel' }, onAccount)
      }
      if (action === 'cancel' && isCoach) await must(admin.from('store_orders').update({ ended_by_coach: true }).eq('id', order.id), 'order')
      await applySubscription(stripe, admin, order.stripe_account_id, order.stripe_subscription_id)
      if (action === 'cancel') {
        const { data: me } = await admin.from('profiles').select('display_name').eq('id', user.id).maybeSingle()
        await notify(admin, {
          user_id: isCoach ? order.buyer_id : order.coach_id, actor_id: user.id, type: 'store_cancelled', entity_type: 'store_order', entity_id: order.id,
          title: `Cancelled: ${order.title}`,
          message: isCoach
            ? `${me?.display_name ?? 'Your coach'} has ended this subscription. You won't be charged again.`
            : `${me?.display_name ?? 'A client'} has cancelled and won't be charged again.`,
          action_url: isCoach ? '/purchases' : '/coach/store',
        })
      }
      return json({ ok: true })
    }

    // ── Coach: refund one payment in full ───────────────────────────
    if (action === 'refund') {
      const payment = await must(admin.from('store_payments').select('*, order:store_orders(*)').eq('id', body.paymentId).maybeSingle(), 'payment')
      if (!payment || payment.coach_id !== user.id) return json({ error: 'Payment not found' }, 404)
      if (!payment.stripe_payment_intent_id || payment.refunded_cents >= payment.amount_cents) return json({ error: 'There is nothing left to refund' }, 409)
      const account = payment.order.stripe_account_id
      const refund = await stripe.refunds.create(
        { payment_intent: payment.stripe_payment_intent_id, refund_application_fee: true },
        { stripeAccount: account, idempotencyKey: `refund-${payment.id}-${payment.refunded_cents}` },
      )
      if (refund.status === 'failed' || refund.status === 'canceled') return json({ error: 'Stripe could not make this refund. Check your Stripe balance.' }, 409)
      const charge = typeof refund.charge === 'string' ? refund.charge : refund.charge?.id
      if (charge) await applyRefund(stripe, admin, account, charge)
      return json({ ok: true })
    }

    return json({ error: 'Unknown action' }, 400)
  } catch (error) {
    console.error('storefront error:', error)
    return json({ error: error instanceof Error ? error.message : 'Something went wrong' }, 500)
  }
})
