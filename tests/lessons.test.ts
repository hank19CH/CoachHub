import { test } from 'node:test'
import assert from 'node:assert/strict'
import { exerciseRowsFromSession } from '../supabase/functions/_shared/planDelivery'
import { generateBlock, weekTotals, type Prescription } from '../src/services/programEngine'
import { copyExercises, describeItems } from '../src/utils/sessionItems'

const squat = (over: Partial<Prescription> = {}): Prescription => ({ name: 'Squat', order: 0, sets: '4', reps: '5', intensity_percent: 75, ...over })
const lesson = (name: string, over: Partial<Prescription> = {}): Prescription => ({ name, order: 9, is_lesson: true, video_url: 'https://youtu.be/dQw4w9WgXcQ', ...over })
const day = (exercises: Prescription[]) => [{ day_of_week: 0, session_name: 'Mon', exercises }]
const cfg = { shape: 'steady_build', weeks: 3, deload: 'none' } as const
const names = (w: { sessions: { exercises: Prescription[] }[] }) => w.sessions[0]!.exercises.map(e => e.name)

test('a published lesson keeps its video, its text and the place the coach gave it', () => {
  const rows = exerciseRowsFromSession('w', [lesson('Welcome', { description: 'Hello' }), squat()])
  assert.deepEqual(rows.map(r => [r.name, r.order_index, r.is_lesson]), [['Welcome', 0, true], ['Squat', 1, false]])
  assert.equal(rows[0]!.video_url, 'https://youtu.be/dQw4w9WgXcQ')
  assert.equal(rows[0]!.description, 'Hello')
})

test("Week 1's lessons are not repeated in the weeks generated from it", () => {
  const block = generateBlock(day([lesson('Welcome'), squat(), lesson('Recap')]), cfg)
  assert.deepEqual(block.map(names), [['Welcome', 'Squat', 'Recap'], ['Squat'], ['Squat']])
})

test('regenerating keeps the lessons a coach added to a later week, in place', () => {
  const canonical = day([squat(), squat({ name: 'Bench', order: 1 })])
  const block = generateBlock(canonical, cfg, { 2: day([squat(), lesson('Why week 2 matters', { order: 1, pinned: true }), squat({ name: 'Bench', order: 1 })]) })
  assert.deepEqual(names(block[1]!), ['Squat', 'Why week 2 matters', 'Bench'])
  assert.deepEqual(names(block[2]!), ['Squat', 'Bench'])
})

test('lessons add nothing to training totals', () => {
  assert.deepEqual(weekTotals(day([squat(), lesson('Welcome')])), weekTotals(day([squat()])))
})

test('counts and copies', () => {
  assert.equal(describeItems([{ is_section_header: true }, {}, { is_lesson: true }]), '1 exercise, 1 lesson')
  assert.equal(describeItems([{ is_lesson: true }, { is_lesson: true }]), '2 lessons')
  assert.equal(describeItems([]), '0 exercises')
  assert.deepEqual(copyExercises([{ id: 'a', workout_id: 'old', name: 'Warm-up', is_section_header: true }], 'new'),
    [{ workout_id: 'new', name: 'Warm-up', is_section_header: true }])
})
