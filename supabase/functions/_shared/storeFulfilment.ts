// Storefront fulfilment — what a buyer gets once Stripe confirms payment, and what ends when they stop.
// Runs with the service role. Safe to repeat and safe to run twice at once (Stripe retries events, and
// the buyer's return from checkout does the same work as the webhook).
//
//   program   → every session of the plan on the buyer's calendar, from the week they chose. The buyer
//               does not join the roster or use a seat, and their results stay private, unless the
//               coach set the program to add buyers to the roster (joins_roster).
//   service   → a job on the coach's to-do list, with the buyer's answer and a due date
//   coaching  → joins the roster (uses a seat), plus the starting plan if there is one; the coach publishes weekly
//   squad     → joins the roster and the group; the coach publishes to the group
//
// Ending: a subscription that ends removes the group/plan link and, unless another live subscription
// or an invite holds it, the roster link. A refunded program takes back the sessions not done yet.

import {
  addDays,
  exerciseRowsFromSession,
  isoDate,
  nextMonday,
  orderedWeekIds,
  sessionDate,
  sortSessions,
  type DeliveryBlock,
  type DeliverySession,
} from './planDelivery.ts'

// deno-lint-ignore no-explicit-any
export type Admin = any

export const PLATFORM_FEE_PERCENT = 10

export function applicationFeeCents(amountCents: number): number {
  return Math.round((amountCents * PLATFORM_FEE_PERCENT) / 100)
}

export const isRecurring = (kind: string) => kind === 'coaching' || kind === 'squad'

/** supabase-js returns errors instead of throwing. Here a lost write means a paid order with nothing behind it. */
// deno-lint-ignore no-explicit-any
export async function must(query: any, what: string): Promise<any> {
  const { data, error } = await query
  if (error) throw new Error(`${what}: ${error.message}`)
  return data
}

/** YYYY-MM-DD as "4 Jan 2027" */
export const niceDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

export async function notify(admin: Admin, row: Record<string, unknown>) {
  const { error } = await admin.from('notifications').insert(row)
  if (error) console.error('notify failed:', error.message)
}

/** Put every session of a plan on one athlete's calendar. Returns how many. */
export async function deliverWholePlan(
  admin: Admin,
  o: { planId: string; coachId: string; athleteId: string; orderId: string; startIso: string },
): Promise<number> {
  const plan = await must(
    admin.from('plans').select('id, training_blocks(id, order_index, block_weeks(id, week_number))').eq('id', o.planId).single(),
    'plan',
  )
  const weekIds = orderedWeekIds((plan.training_blocks ?? []) as DeliveryBlock[])
  if (!weekIds.length) return 0
  const sessions = (await must(
    admin.from('plan_sessions')
      .select('id, block_week_id, day_of_week, order_index, session_name, session_data, workout_id')
      .in('block_week_id', weekIds),
    'plan sessions',
  )) as DeliverySession[]

  // A first try that failed halfway may have left some behind
  await must(admin.from('workout_assignments').delete().eq('store_order_id', o.orderId).eq('status', 'pending'), 'clear earlier try')

  const workouts: Record<string, unknown>[] = []
  const exercises: Record<string, unknown>[] = []
  const assignments: Record<string, unknown>[] = []
  for (const [offset, weekId] of weekIds.entries()) {
    for (const s of sortSessions(sessions.filter(x => x.block_week_id === weekId))) {
      let workoutId = s.workout_id
      if (!workoutId) {
        workoutId = crypto.randomUUID()
        workouts.push({
          id: workoutId,
          coach_id: o.coachId,
          name: s.session_name || 'Session',
          plan_id: o.planId,
          block_week_id: weekId,
          day_index: s.day_of_week,
          is_library: false,
          is_template: false,
        })
        exercises.push(...exerciseRowsFromSession(workoutId, s.session_data))
      }
      const date = sessionDate(o.startIso, offset, s.day_of_week)
      // No plan_session_id: that link belongs to weeks the coach publishes, which move when the coach moves them
      assignments.push({
        workout_id: workoutId,
        athlete_id: o.athleteId,
        coach_id: o.coachId,
        assigned_date: date,
        status: 'pending',
        load_modifier: 1.0,
        source: 'store_purchase',
        plan_id: o.planId,
        block_week_id: weekId,
        store_order_id: o.orderId,
      })
    }
  }
  if (workouts.length) await must(admin.from('workouts').insert(workouts), 'workouts')
  if (exercises.length) await must(admin.from('exercises').insert(exercises), 'exercises')
  if (assignments.length) await must(admin.from('workout_assignments').insert(assignments), 'assignments')
  return assignments.length
}

async function joinRoster(admin: Admin, coachId: string, athleteId: string) {
  // An ACTIVE link (from an invite, say) is left as it is, so ending this purchase can never end it.
  const link = await must(
    admin.from('coach_athletes').select('id, status').eq('coach_id', coachId).eq('athlete_id', athleteId).maybeSingle(),
    'roster',
  )
  if (link?.status === 'active') return
  const row = { status: 'active', invited_via: 'purchase', started_at: new Date().toISOString(), ended_at: null }
  await must(
    link
      ? admin.from('coach_athletes').update(row).eq('id', link.id)
      : admin.from('coach_athletes').insert({ coach_id: coachId, athlete_id: athleteId, ...row }),
    'roster',
  )
}

/** Give the buyer what they paid for. Does nothing if it was already done. */
export async function fulfilOrder(admin: Admin, orderId: string): Promise<void> {
  // Claim the order, so a second event arriving now can't deliver it again
  const now = new Date()
  const claimed = await must(admin.rpc('claim_store_order', { p_order_id: orderId }), 'claim order')
  const order = claimed?.[0]
  if (!order) {
    const row = await must(admin.from('store_orders').select('fulfilled_at').eq('id', orderId).maybeSingle(), 'order')
    if (row && !row.fulfilled_at) throw new Error(`order ${orderId} is being fulfilled already`) // Stripe tries again later
    return
  }

  let delivered = 0
  let missing = '' // what the order should have delivered but no longer exists
  try {
    if (isRecurring(order.kind) || order.joins_roster) await joinRoster(admin, order.coach_id, order.buyer_id)
    if (order.kind === 'program') {
      if (order.plan_id) {
        delivered = await deliverWholePlan(admin, {
          planId: order.plan_id, coachId: order.coach_id, athleteId: order.buyer_id, orderId,
          startIso: order.start_date ?? nextMonday(now),
        })
      }
      if (!delivered) missing = 'the plan'
    }
    if (order.kind === 'coaching' && order.plan_id) {
      await must(
        admin.from('plan_athletes').upsert({ plan_id: order.plan_id, athlete_id: order.buyer_id }, { onConflict: 'plan_id,athlete_id', ignoreDuplicates: true }),
        'plan link',
      )
    }
    if (order.kind === 'squad') {
      if (order.group_id) {
        await must(
          admin.from('group_members').upsert({ group_id: order.group_id, athlete_id: order.buyer_id }, { onConflict: 'group_id,athlete_id', ignoreDuplicates: true }),
          'group',
        )
      } else missing = 'the group'
    }
    await must(admin.from('store_orders').update({ fulfilled_at: now.toISOString(), updated_at: now.toISOString() }).eq('id', orderId), 'finish order')
  } catch (e) {
    await admin.from('store_orders').update({ fulfilling_at: null }).eq('id', orderId)
    throw e
  }

  // Tell both sides
  const { data: buyer } = await admin.from('profiles').select('display_name').eq('id', order.buyer_id).maybeSingle()
  const money = `${(order.amount_cents / 100).toFixed(2)} ${String(order.currency).toUpperCase()}`
  const entity = { entity_type: 'store_order', entity_id: order.id }
  await notify(admin, {
    ...entity,
    user_id: order.coach_id,
    actor_id: order.buyer_id,
    type: 'store_sale',
    title: missing ? `Sold, but not delivered: ${order.title}` : `New sale: ${order.title}`,
    message: `${buyer?.display_name ?? 'Someone'} bought ${order.title} (${money}).` + (missing
      ? ` We could not find ${missing} it delivers, so send it yourself or refund them.`
      : order.kind === 'service' ? ` It's on your to-do list${order.due_date ? `, due ${niceDate(order.due_date)}` : ''}.` : ''),
    action_url: '/coach/store',
  })
  await notify(admin, {
    ...entity,
    user_id: order.buyer_id,
    actor_id: order.coach_id,
    type: 'store_purchase',
    title: `You're in: ${order.title}`,
    message: missing
      ? 'Your coach has been asked to set this up for you. You can message them from Purchases.'
      : order.kind === 'program'
        ? `${delivered} sessions are on your calendar, from the week of ${niceDate(order.start_date ?? nextMonday(now))}.`
        : order.kind === 'service'
          ? `Your coach has been told${order.due_date ? `, and aims to finish by ${niceDate(order.due_date)}` : ''}. Message them from Purchases.`
          : order.kind === 'squad'
            ? 'You have joined the squad. Your coach will send your sessions.'
            : 'Your coach has been told and will set up your training.',
    action_url: order.kind === 'service' || missing ? '/purchases' : '/athlete/dashboard',
  })
}

/** A subscription ended or a purchase was refunded: undo the access that came with it. */
export async function revokeOrder(admin: Admin, orderId: string): Promise<void> {
  const order = await must(admin.from('store_orders').select('*').eq('id', orderId).maybeSingle(), 'order')
  if (!order?.fulfilled_at) return

  if (order.kind === 'program') {
    await must(admin.from('workout_assignments').delete().eq('store_order_id', order.id).eq('status', 'pending'), 'take back sessions')
  }
  if (!isRecurring(order.kind) && !order.joins_roster) return

  if (order.kind === 'squad' && order.group_id) {
    await must(admin.from('group_members').delete().eq('group_id', order.group_id).eq('athlete_id', order.buyer_id), 'group')
  }
  // Another live subscription with this coach, or a program that came with a place, keeps the roster link
  const others = await must(
    admin.from('store_orders').select('id').eq('coach_id', order.coach_id).eq('buyer_id', order.buyer_id)
      .neq('id', order.id).or('status.in.(active,past_due),and(joins_roster.is.true,status.eq.paid)'),
    'other purchases',
  )
  if (others.length) return
  const ended = await must(
    admin.from('coach_athletes').update({ status: 'inactive', ended_at: new Date().toISOString() })
      .eq('coach_id', order.coach_id).eq('athlete_id', order.buyer_id).eq('status', 'active').eq('invited_via', 'purchase').select('id'),
    'roster',
  )
  if (!ended.length) return
  // Same as leaving a coach: undone sessions go, except ones that were bought outright
  await must(
    admin.from('workout_assignments').delete().eq('coach_id', order.coach_id).eq('athlete_id', order.buyer_id)
      .eq('status', 'pending').is('store_order_id', null),
    'sessions',
  )
  if (order.plan_id) {
    await must(admin.from('plan_athletes').delete().eq('plan_id', order.plan_id).eq('athlete_id', order.buyer_id), 'plan link')
  }
}

/** The start week for a program: the Monday the buyer asked for if it is sensible, else the coming Monday. */
export function programStart(asked: unknown, today = new Date()): string {
  const fallback = nextMonday(today)
  if (typeof asked !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(asked)) return fallback
  // A week back covers "this week" and time zones; half a year ahead is plenty
  if (asked < addDays(isoDate(today), -7) || asked > addDays(isoDate(today), 185)) return fallback
  return sessionDate(asked, 0, 0)
}
