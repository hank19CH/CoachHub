import test from 'node:test'
import assert from 'node:assert/strict'
import { finishedSessions, join } from '../supabase/functions/smart-import/partial.ts'

const session = (day: string) => ({ day, rows: [{ exercise: 'Squat "low {bar}"', notes: 'a\\b ]}' }] })
const whole = { problem: '', program_name: 'P', sessions: [session('1'), session('2')] }

test('keeps only finished sessions, wherever the answer was cut', () => {
  const text = JSON.stringify(whole)
  const firstEnds = text.indexOf(',{"day":"2"')
  for (let cut = 0; cut <= text.length; cut++) {
    const got = finishedSessions(text.slice(0, cut))
    const days = got?.sessions.map(s => (s as { day?: string }).day) ?? []
    assert.deepEqual(days, cut < firstEnds ? [] : cut < text.length - 2 ? ['1'] : ['1', '2'])
  }
})

test('joins the parts in order', () => {
  const a = { ...whole, sessions: [session('1')] }
  assert.deepEqual(join(a, { problem: '', program_name: '', sessions: [session('2')] }), whole)
  assert.deepEqual(join(null, a), a)
})
