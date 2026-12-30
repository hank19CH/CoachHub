import assert from 'node:assert/strict'
import { test } from 'node:test'
import { threadComments } from '../src/utils/comments'
import { momentCaption } from '../src/utils/moments'
import { TOPICS } from '../src/config/topics'

const c = (id: string, parent_id: string | null = null) => ({ id, parent_id })
const shape = (list: ReturnType<typeof c>[]) => threadComments(list).map(t => [t.comment.id, t.replies.map(r => r.id)])

test('replies, and replies to replies, sit under the first comment', () => {
  assert.deepEqual(shape([c('a'), c('b'), c('a1', 'a'), c('a2', 'a1'), c('b1', 'b')]), [['a', ['a1', 'a2']], ['b', ['b1']]])
})

test('replies to a comment that is gone or hidden are left out', () => {
  assert.deepEqual(shape([c('a'), c('x1', 'x'), c('x2', 'x1')]), [['a', []]])
})

test('ready-made posts read naturally', () => {
  const base = { key: 'k', happened_at: '2026-12-30T00:00:00Z' }
  assert.equal(momentCaption({ ...base, kind: 'pb', name: 'Back squat', pb_type: 'weight', value: 120 }), 'New personal best: Back squat, 120 kg.')
  assert.equal(momentCaption({ ...base, kind: 'sessions', name: null, pb_type: null, value: 50 }), '50 training sessions done.')
})

test('topics fit the database column and are not repeated', () => {
  assert.equal(new Set(TOPICS.map(t => t.value)).size, TOPICS.length)
  assert.ok(TOPICS.every(t => t.value.length <= 40))
})
