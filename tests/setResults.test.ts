import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  beats, blankRows, describePrescription, describeRows, formatSeconds, logMode, parseSeconds, pbCandidate, scaleLoad, summarize,
} from '../src/utils/setResults'

test('times keep hundredths and accept minutes, hours and a decimal comma', () => {
  assert.equal(parseSeconds('4.52'), 4.52)
  assert.equal(parseSeconds('4,52'), 4.52)
  assert.equal(parseSeconds('1:02.5'), 62.5)
  assert.equal(parseSeconds('1:02:30'), 3750)
  for (const bad of ['', '0', 'fast', '-4', '4.5s']) assert.equal(parseSeconds(bad), null)
  assert.equal(formatSeconds(4.5), '4.50s')
  assert.equal(formatSeconds(62.5), '1:02.50')
  assert.equal(formatSeconds(300), '5:00')
})

test('each kind of exercise gets the right rows', () => {
  const run = { sets: 2, reps: '3', distance_meters: 20 }
  assert.equal(logMode(run), 'timed_reps')
  assert.deepEqual(blankRows(run).map(r => [r.set, r.rep]), [[1, 1], [1, 2], [1, 3], [2, 1], [2, 2], [2, 3]])
  assert.equal(blankRows({ sets: 3, reps: '10' }).length, 3)
  assert.deepEqual(blankRows({ sets: 3, duration_seconds: 30 }), [])
  // Loaded carries and holds still take a weight
  assert.equal(blankRows({ sets: 1, distance_meters: 40, weight_kg: 32 })[0]?.weight_kg, 32)
  assert.equal(logMode({ sets: 3, duration_seconds: 30, weight_kg: 10 }), 'sets')
})

test('best time is the fastest, best weight the heaviest', () => {
  const rows = [{ set: 1, seconds: 4.6, weight_kg: 40 }, { set: 2, seconds: 4.52, weight_kg: 45 }, { set: 3 }]
  assert.deepEqual(summarize(rows), { seconds: 4.52, weight_kg: 45 })
  assert.ok(beats('time', 4.5, 4.52) && !beats('time', 4.52, 4.52) && beats('weight', 46, 45))
})

test('only a time over a distance or a weight counts as a best', () => {
  const run = { distance_meters: 20 }
  assert.deepEqual(pbCandidate('Sprint', run, [{ set: 1, seconds: 3.1 }]), { exercise_name: 'Sprint 20m', pb_type: 'time', value: 3.1 })
  assert.equal(pbCandidate('Sprint', run, [{ set: 1, seconds: null }]), null)
  assert.equal(pbCandidate('Plank', { duration_seconds: 30 }, []), null)
})

test('results and prescriptions read back in one line', () => {
  assert.deepEqual(describeRows([{ set: 1, seconds: 4.52 }, { set: 2, reps: '10', weight_kg: 40 }, { set: 3 }]), ['4.52s', '10 × 40 kg'])
  assert.equal(describePrescription({ sets: 3, reps: '10', weight_kg: 40 }), '3 × 10 @ 40 kg')
  assert.equal(describePrescription({ sets: 2, reps: '3', distance_meters: 20 }), '2 × 3 × 20m')
  // The coach's per-athlete load reaches weights and percentages, and nothing else
  assert.equal(describePrescription(scaleLoad({ sets: 3, reps: '5', weight_kg: 97.5, intensity_percent: 80 }, 0.85)), '3 × 5 @ 83 kg, 68%')
  assert.equal(describePrescription(scaleLoad({ sets: 3, reps: '5', weight_kg: 97.5 }, 1)), '3 × 5 @ 97.5 kg')
  // Everything the coach prescribed reaches the athlete
  assert.equal(
    describePrescription({ sets: 5, reps: '5', weight_kg: 100, intensity_percent: 80, tempo: '3-1-1', rpe: 8 }),
    '5 × 5 @ 100 kg, 80% · tempo 3-1-1 · RPE 8',
  )
  assert.equal(describePrescription({ sets: 5, reps: '5', intensity_percent: 80 }), '5 × 5 @ 80%')
  assert.equal(
    describePrescription({ distance_meters: 2000, intensity_prescription: 'race pace', target_time_seconds: 420 }),
    '2000m · race pace · target 7:00',
  )
})
