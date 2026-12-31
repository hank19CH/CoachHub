import { test } from 'node:test'
import assert from 'node:assert/strict'
import { monthlyRecurring, parsePrice, startWeeks, sumPayments, validateDraft, type ProductDraft } from '../src/utils/storeRules'
import { applicationFeeCents, niceDate, programStart } from '../supabase/functions/_shared/storeFulfilment'
import { invoiceSubscriptionId, periodEndIso } from '../supabase/functions/_shared/storeEvents'

test('prices are read as cents, and anything unclear is refused', () => {
  assert.equal(parsePrice('49'), 4900)
  assert.equal(parsePrice(' 49.50 '), 4950)
  assert.equal(parsePrice('49,5'), 4950)
  assert.equal(parsePrice('19.99'), 1999)
  for (const bad of ['', '$49', '1,299', '-5', '1.999', 'free']) assert.ok(Number.isNaN(parsePrice(bad)), bad)
})

test('the platform fee is 10%, rounded to a cent', () => {
  assert.equal(applicationFeeCents(5000), 500)
  assert.equal(applicationFeeCents(1999), 200)
})

test('a program starts on a Monday the buyer may choose', () => {
  const wed = new Date(2027, 0, 6)
  assert.equal(programStart('2027-01-18', wed), '2027-01-18')
  assert.equal(programStart('2027-01-20', wed), '2027-01-18') // snapped to its Monday
  assert.equal(programStart('2020-01-06', wed), '2027-01-11')
  assert.equal(programStart('2029-01-01', wed), '2027-01-11')
  assert.equal(programStart('nonsense', wed), '2027-01-11')
  const weeks = startWeeks(new Date(2027, 0, 5))
  assert.equal(weeks[0]!.value, '2027-01-04') // Tuesday: this week still works
  assert.equal(weeks[1]!.value, '2027-01-11')
  assert.equal(startWeeks(new Date(2027, 0, 8))[0]!.value, '2027-01-11') // Friday: next week
  assert.equal(niceDate('2027-01-04'), '4 Jan 2027')
})

test('sales totals keep currencies apart and take off refunds and fees', () => {
  const pay = (amount_cents: number, refunded_cents: number, fee_cents: number, currency: string, paid_at: string) =>
    ({ amount_cents, refunded_cents, fee_cents, currency, paid_at })
  const list = [pay(5000, 0, 500, 'aud', '2027-01-10'), pay(5000, 5000, 0, 'aud', '2027-01-11'), pay(2000, 0, 200, 'usd', '2026-12-01')]
  assert.deepEqual(sumPayments(list), [
    { currency: 'aud', gross: 10000, refunded: 5000, fee: 500, net: 4500 },
    { currency: 'usd', gross: 2000, refunded: 0, fee: 200, net: 1800 },
  ])
  assert.equal(sumPayments(list, new Date(2027, 0, 1)).length, 1)
})

test('monthly income counts weekly plans as 52 weeks a year and leaves out ones that are ending', () => {
  const sub = (amount_cents: number, billing_interval: 'week' | 'month', cancel_at_period_end = false, status: 'active' | 'past_due' = 'active') =>
    ({ amount_cents, billing_interval, cancel_at_period_end, status, currency: 'aud' as const })
  assert.deepEqual(monthlyRecurring([sub(18000, 'month'), sub(1200, 'week'), sub(9900, 'month', true), sub(9900, 'month', false, 'past_due')]),
    [{ currency: 'aud', cents: 18000 + 5200 }])
})

test('an offer that could not be delivered cannot be published', () => {
  const draft: ProductDraft = {
    kind: 'program', title: 'Base', description: '', price_cents: 4900, currency: 'aud', billing_interval: null, plan_id: null, group_id: null,
    is_published: true, requires_application: false, joins_roster: false, max_active: null, turnaround_days: null, buyer_question: '',
  }
  assert.match(validateDraft(draft)!, /plan/)
  assert.equal(validateDraft({ ...draft, is_published: false }), null)
  assert.equal(validateDraft({ ...draft, plan_id: 'p' }), null)
  assert.match(validateDraft({ ...draft, kind: 'squad', billing_interval: 'week' })!, /group/)
  assert.match(validateDraft({ ...draft, kind: 'coaching' })!, /weekly or monthly/)
  assert.match(validateDraft({ ...draft, price_cents: NaN })!, /price/)
  assert.match(validateDraft({ ...draft, kind: 'service', turnaround_days: 2.5 })!, /Days/)
})

test('Stripe objects are read in both the older and the newer shape', () => {
  assert.equal(periodEndIso({ current_period_end: 1800000000 }), '2027-01-15T08:00:00.000Z')
  assert.equal(periodEndIso({ items: { data: [{ current_period_end: 1800000000 }] } }), '2027-01-15T08:00:00.000Z')
  assert.equal(periodEndIso({}), null)
  assert.equal(invoiceSubscriptionId({ subscription: 'sub_1' }), 'sub_1')
  assert.equal(invoiceSubscriptionId({ parent: { subscription_details: { subscription: { id: 'sub_2' } } } }), 'sub_2')
  assert.equal(invoiceSubscriptionId({}), null)
})
