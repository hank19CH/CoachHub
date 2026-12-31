import assert from 'node:assert/strict'
import { test } from 'node:test'
import { actionLabel, adminError, reasonSummary } from '../src/utils/adminText'

test('reasons are listed once, most common first', () => {
  assert.equal(reasonSummary(['hate', 'spam', 'spam']), 'Spam or scam (2), Hate speech')
  assert.equal(reasonSummary(['something_new']), 'something_new')
})

test('the log still reads well after an account is deleted', () => {
  assert.equal(actionLabel('removed_post', 'sam'), 'Removed a post by @sam')
  assert.equal(actionLabel('suspended', null), 'Suspended a deleted account')
})

test('database refusals become something to act on', () => {
  assert.match(adminError(new Error('PAYS_THROUGH_STRIPE')), /Stripe/)
  assert.match(adminError(new Error('connection reset')), /try again/)
})
