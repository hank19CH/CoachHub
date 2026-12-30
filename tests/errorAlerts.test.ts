import assert from 'node:assert/strict'
import { test } from 'node:test'
import { describeError } from '../src/utils/errorAlerts'

const id = '9a1607e1-ec35-4be8-83ff-d7c8a03a737c'

test('an error report says what failed and where, without identifying anyone', () => {
  assert.deepEqual(
    describeError(['Error loading plan:', { message: `No row ${id} for sam@example.com` }], `/coach/athletes/${id}`),
    { message: 'No row [id] for [email]', place: 'Error loading plan:', path: '/coach/athletes/[id]' },
  )
  assert.equal(describeError(['x', new Error('boom')], '/@sam')?.path, '/@[name]')
  assert.equal(describeError(['x', new Error('boom')], '/invite/AB12CD34')?.path, '/invite/[code]')
  assert.equal(describeError(['Only words'], '/')?.message, 'Only words')
})

test('lost signal and wrong passwords are not reported', () => {
  assert.equal(describeError(['Error loading plan:', new TypeError('Failed to fetch')], '/'), null)
  assert.equal(describeError(['Sign in', { message: 'Invalid login credentials' }], '/login'), null)
  assert.equal(describeError([], '/'), null)
})
