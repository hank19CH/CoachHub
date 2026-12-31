import { test } from 'node:test'
import assert from 'node:assert/strict'
import { attentionReasons, exerciseTrends, needsAttention, sessionsPerWeek } from '../src/utils/progress'

test('weeks run Monday to Sunday and empty ones count as 0', () => {
  // 2026-12-31 is a Thursday
  const weeks = sessionsPerWeek(['2026-12-28', '2026-12-31', '2026-12-27', '2026-12-13', '2025-01-01'], '2026-12-31', 4)
  assert.deepEqual(weeks, [
    { week: '2026-12-07', count: 1 }, { week: '2026-12-14', count: 0 }, { week: '2026-12-21', count: 1 }, { week: '2026-12-28', count: 2 },
  ])
})

const session = (day: string, results: [string, object, object[]][]) => ({
  completed_at: `${day}T12:00:00`,
  exercise_results: results.map(([name, p, set_results]) => ({ exercise: { name, ...p }, set_results })) as any,
})

test('a trend keeps the best of each day: heaviest weight, fastest time per distance', () => {
  const trends = exerciseTrends([
    session('2026-12-10', [['Squat', { reps: '5' }, [{ set: 1, weight_kg: 100 }, { set: 2, weight_kg: 110 }]], ['Sprint', { distance_meters: 60 }, [{ set: 1, seconds: 7.2 }, { set: 2, seconds: 7.1 }]]]),
    session('2026-12-10', [['Squat', { reps: '5' }, [{ set: 1, weight_kg: 105 }]]]),
    session('2026-12-03', [['Squat', { reps: '5' }, [{ set: 1, weight_kg: 95 }]], ['Sprint', { distance_meters: 60 }, [{ set: 1, seconds: 7.3 }]], ['Sprint', { distance_meters: 20 }, [{ set: 1, seconds: 3 }]]]),
  ])
  assert.deepEqual(trends.map(t => [t.name, t.type, t.points.map(p => p.value)]), [
    ['Sprint 60m', 'time', [7.3, 7.1]], ['Squat', 'weight', [95, 110]],
  ])
})

test('results with nothing to compare are left out', () => {
  const plank = session('2026-12-10', [['Plank', { duration_seconds: 30 }, []]])
  assert.deepEqual(exerciseTrends([plank, { ...plank, exercise_results: [{ exercise: null, set_results: null }] }]), [])
})

const fine = { readiness: 8, missed: 0, waiting: 0, planned: true }
test('an athlete on track needs nothing, and no check-in is not a low one', () => {
  assert.deepEqual(attentionReasons(fine), [])
  assert.deepEqual(attentionReasons({ ...fine, readiness: null }), [])
  assert.equal(attentionReasons({ ...fine, readiness: 5 }).length, 0)
})

test('urgent reasons come first', () => {
  const list = needsAttention([
    { id: 'fine', signals: fine },
    { id: 'two small', signals: { ...fine, waiting: 1, planned: false } },
    { id: 'low', signals: { ...fine, readiness: 4 } },
    { id: 'low and missed', signals: { ...fine, readiness: 2, missed: 3 } },
  ])
  assert.deepEqual(list.map(a => a.id), ['low and missed', 'low', 'two small'])
  assert.equal(attentionReasons({ ...fine, missed: 1 })[0]!.text, '1 session not done in the last 7 days')
})
