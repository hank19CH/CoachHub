/** AI import: from what Sonnet copied to a program, with the coach settling what was unclear. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findQuestions, sheetsToText, toSheet, type Transcript, type TranscriptRow } from '../src/services/sheetImport/transcript.ts'
import { matchSheet } from '../src/services/sheetImport/matchColumns.ts'
import { buildProgram, issueText } from '../src/services/sheetImport/buildProgram.ts'

const row = (r: Partial<TranscriptRow>): TranscriptRow => ({ exercise: 'Back Squat', sets: '', reps: '', load: '', rest: '', notes: '', ...r })
const program = (sessions: Transcript['sessions']): Transcript => ({ program_name: 'Test', sessions })
const build = (t: Transcript, answers?: Record<string, string>) => {
  const sheet = toSheet(t, answers)
  const match = matchSheet(sheet)!
  assert.equal(match.headerRow, 0)
  assert.deepEqual(match.columns.filter(c => c.field === 'skip'), [], 'every column is recognised')
  return { match, ...buildProgram([sheet], match, { programName: 'Test' }) }
}
const week = (out: ReturnType<typeof build>, w = 0) => out.result.blocks[0]!.weeks[w]!.workouts

test('every field arrives in the right place', () => {
  const out = build(program([{
    block: 'GPP', week: '1', day: 'Tuesday', session: 'Speed', rows: [
      row({ section: 'Main', order: 'A1', exercise: '30m Fly', sets: '5', distance: '30 m', target: '3.05 s', rest: '4 min', rpe: '9', notes: 'Stay tall' }),
      row({ section: 'Main', order: 'A2', exercise: 'Plank', sets: '3', time: '30 s', rest: '90 s' }),
      row({ section: 'Gym', exercise: 'Squat', sets: '3', reps: '8-10', load: '70%', tempo: '3-1-1-0' }),
      row({ section: 'Gym', exercise: 'Bench', sets: '3', reps: '5', load: '80 kg' }),
    ],
  }]))
  assert.deepEqual(out.needUnit, [])
  const [s] = week(out)
  assert.equal(s!.name, 'Speed')
  assert.equal(s!.dayOfWeek, 2)
  assert.deepEqual(s!.exercises, [
    { name: 'Main', is_section_header: true },
    { name: '30m Fly', sets: '5', distance_meters: 30, target_time_seconds: 3.05, rest_seconds: 240, rpe: 9, notes: 'Stay tall', superset_group: 'A' },
    { name: 'Plank', sets: '3', duration_seconds: 30, rest_seconds: 90, superset_group: 'A' },
    { name: 'Gym', is_section_header: true },
    { name: 'Squat', sets: '3', reps: '8-10', intensity_percent: 70, tempo: '3-1-1-0' },
    { name: 'Bench', sets: '3', reps: '5', weight: '80kg' },
  ])
})

test('a number with no unit is asked about, never assumed', () => {
  const out = build(program([{ week: '1', day: 'Mon', rows: [row({ sets: '3', reps: '5', load: '80', rest: '2' })] }]))
  assert.deepEqual(out.needUnit.map(i => out.match.columns[i]!.header), ['Load', 'Rest'])
})

test('unclear values are asked about, and only the coach\'s answer is used', () => {
  const t = program([{ week: '1', day: 'Mon', rows: [
    row({ sets: '3', unclear: [{ field: 'reps', seen: '5 or 8' }, { field: 'load', seen: 'smudged' }] }),
    row({ exercise: '', sets: '2', reps: '10', unclear: [{ field: 'exercise', seen: 'RDL?' }] }),
  ] }])
  const [reps, load, name] = findQuestions(t)
  assert.deepEqual(reps, { id: '0:0:reps', where: 'Week 1, Mon, Back Squat', label: 'Reps', seen: '5 or 8', required: false })
  assert.equal(load!.required, false)
  assert.equal(name!.required, true, 'an exercise needs a name')
  assert.equal(name!.where, 'Week 1, Mon, after Back Squat')

  assert.equal(week(build(t))[0]!.exercises[0]!.reps, undefined, 'the guess is never used by itself')
  const [squat, rdl] = week(build(t, { [reps!.id]: '8', [load!.id]: '', [name!.id]: 'Romanian Deadlift' }))[0]!.exercises
  assert.equal(squat!.reps, '8')
  assert.equal(squat!.intensity_percent ?? squat!.weight, undefined)
  assert.equal(rdl!.name, 'Romanian Deadlift')
})

test('a value marked unclear but still filled in is blanked if the coach says so', () => {
  const t = program([{ week: '1', day: 'Mon', rows: [row({ sets: '3', reps: '5', unclear: [{ field: 'reps', seen: '5?' }] })] }])
  assert.equal(findQuestions(t).length, 1)
  assert.equal(week(build(t, { '0:0:reps': '' }))[0]!.exercises[0]!.reps, undefined)
})

test('a session with no day is asked about instead of joining the one before', () => {
  const t = program([
    { week: '1', day: 'Mon', session: 'Upper', rows: [row({ sets: '3', reps: '5' })] },
    { week: '1', day: '', session: '', rows: [row({ exercise: 'Deadlift', sets: '2', reps: '3' })] },
  ])
  const [q, ...rest] = findQuestions(t)
  assert.equal(rest.length, 0)
  assert.deepEqual([q!.label, q!.where, q!.required], ['Day', 'Week 1 (starts with Deadlift)', true])
  const sessions = week(build(t, { [q!.id]: 'Thursday' }))
  assert.deepEqual(sessions.map(s => [s.name, s.dayOfWeek, s.exercises.length]), [['Upper', 1, 1], ['Thursday', 4, 1]])
})

test('files with no weeks or days at all raise no questions', () => {
  const t = program([{ week: '', day: '', session: 'Leg day', rows: [row({ sets: '3', reps: '5' })] }])
  assert.deepEqual(findQuestions(t), [])
  assert.equal(build(t).result.detectedPlanType, 'single_session')
})

test('side-by-side weeks, week ranges and dates land on the right week and day', () => {
  const out = build(program([
    { week: '1-2', day: '2026-08-10', rows: [row({ sets: '3', reps: '5' })] },
    { week: '3', day: '2026-08-26', rows: [row({ sets: '3', reps: '3' })] },
  ]))
  assert.equal(out.result.startDate, '2026-08-10')
  assert.deepEqual([0, 1, 2].map(w => week(out, w).map(s => [s.dayOfWeek, s.exercises[0]!.reps])), [[[1, '5']], [[1, '5']], [[3, '3']]])
})

test('problems name the place in the program, not a row number', () => {
  const out = build(program([{ week: '1', day: 'Mon', rows: [row({ sets: '3', rest: '45 min' })] }]))
  assert.equal(issueText(out.issues[0]!), 'Rest is over 30 minutes. Check the unit (Week 1 Mon Back Squat).')
})

test('a sheet is sent as text with row numbers, and Excel dates as dates', () => {
  const text = sheetsToText([{ name: 'Wk 1', rows: [
    [{ text: 'Squat' }, null, { text: '10-Aug', date: { y: 2026, m: 8, d: 10 } }],
    [null, null, null],
    [null, { text: '70%', percent: 70 }, null],
  ] }])
  assert.equal(text, 'Tab: Wk 1\n1\tSquat\t\t2026-08-10\n3\t\t70%')
  // copied as it stands, the date still turns back into the reps the coach typed
  assert.equal(week(build(program([{ week: '1', day: 'Mon', rows: [row({ sets: '3', reps: '2026-08-10' })] }])))[0]!.exercises[0]!.reps, '8-10')
})
