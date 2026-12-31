import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as XLSX from 'xlsx'
import { readSheets, type Sheet } from '../src/services/sheetImport/readSheets'
import { applySavedMatch, looksSideBySide, matchHeader, matchSheet, saveMatch, type SheetField } from '../src/services/sheetImport/matchColumns'
import { buildProgram, parseLabel, parseLoad, parseSeconds, type BuildOptions } from '../src/services/sheetImport/buildProgram'
import { exerciseRowsFromSession } from '../supabase/functions/_shared/planDelivery'

type V = string | number | null
const toBuffer = (wb: XLSX.WorkBook) => XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer
function workbook(tabs: Record<string, V[][]>, edit?: (ws: XLSX.WorkSheet) => void): Sheet[] {
  const wb = XLSX.utils.book_new()
  for (const [name, rows] of Object.entries(tabs)) {
    const ws = XLSX.utils.aoa_to_sheet(rows)
    edit?.(ws)
    XLSX.utils.book_append_sheet(wb, ws, name)
  }
  return readSheets(toBuffer(wb), 'program.xlsx')
}
const csv = (text: string) => readSheets(new TextEncoder().encode(text).buffer as ArrayBuffer, 'program.csv')
function run(sheets: Sheet[], opts: Partial<BuildOptions> = {}, units: Partial<Record<SheetField, string>> = {}) {
  const match = matchSheet(sheets[0]!)!
  for (const c of match.columns) if (units[c.field]) c.unit = units[c.field]
  return { match, ...buildProgram(sheets, match, { programName: 'Test', ...opts }) }
}
const session = (out: ReturnType<typeof run>, b: number, w: number, s: number) => out.result.blocks[b]!.weeks[w]!.workouts[s]!

test('headers are matched with their units, and unknown ones are left alone', () => {
  assert.deepEqual(matchHeader('Rest (sec)'), { field: 'rest', unit: 's' })
  assert.deepEqual(matchHeader('Distance (m)'), { field: 'distance', unit: 'm' })
  assert.deepEqual(matchHeader('% 1RM'), { field: 'load', unit: '%' })
  assert.deepEqual(matchHeader('Weight kg'), { field: 'load', unit: 'kg' })
  assert.deepEqual(matchHeader('Load'), { field: 'load' })
  assert.deepEqual(matchHeader('Sets x Reps'), { field: 'sets_reps' })
  assert.deepEqual(matchHeader('Tempo (m)'), { field: 'skip' })
  assert.deepEqual(matchHeader('Actual weight'), { field: 'skip' })
})

test('one row per exercise, 12 columns, with rows for two versions of the program', () => {
  const head = ['Week', 'Day', 'Order', 'Part', 'Exercise', 'Sets', 'Reps', 'Distance (m)', 'Time (sec)', 'Note', 'Rest', 'Track']
  const rows: V[][] = [head,
    [1, 'Mon', 1, 'Warm-up', 'A-skip', 2, null, 20, null, 'Tall', 'walk back', 'Both'],
    [1, 'Mon', 2, 'Sprints', 'Block start', 4, 1, 30, null, null, '3-4 min', 'Both'],
    [1, 'Wed', 1, 'Strength', 'Back squat', 4, 5, null, null, null, '3 min', 'Gym'],
    [1, 'Wed', 1, 'Strength', 'Split squat', 4, 10, null, 30, null, '90 sec', 'Bodyweight'],
    [2, 'Mon', 1, 'Sprints', 'Block start', 5, 1, 30, null, null, '4 min', 'Both'],
  ]
  const all = run(workbook({ Program: rows }))
  assert.deepEqual(all.filterValues, ['Both', 'Gym', 'Bodyweight'])
  assert.equal(all.exercises, 5)

  const out = run(workbook({ Program: rows }), { excluded: ['Bodyweight'] })
  assert.equal(out.exercises, 4)
  assert.equal(out.sessions, 3)
  assert.equal(out.result.durationWeeks, 2)
  assert.deepEqual(out.needUnit, [])
  const mon = session(out, 0, 0, 0)
  assert.equal(mon.dayOfWeek, 1)
  assert.deepEqual(mon.exercises, [
    { name: 'Warm-up', is_section_header: true },
    { name: 'A-skip', sets: '2', distance_meters: 20, notes: 'Tall. Rest: walk back' },
    { name: 'Sprints', is_section_header: true },
    { name: 'Block start', sets: '4', reps: '1', distance_meters: 30, rest_seconds: 240, notes: 'Rest: 3-4 min' },
  ])
  assert.deepEqual(session(out, 0, 0, 1).exercises.map(e => e.name), ['Strength', 'Back squat'])
})

test('a load without a unit is never guessed', () => {
  const sheets = workbook({ P: [['Exercise', 'Sets', 'Reps', 'Load'], ['Squat', 3, 5, 7], ['Bench', 3, 5, 8]] })
  const loads = (o: ReturnType<typeof run>) => session(o, 0, 0, 0).exercises
  const unknown = run(sheets)
  assert.deepEqual(unknown.needUnit, [3])
  assert.equal(loads(unknown)[0]!.intensity_percent, undefined)
  assert.equal(loads(run(sheets, {}, { load: 'rpe' }))[0]!.rpe, 7)
  assert.equal(loads(run(sheets, {}, { load: 'kg' }))[0]!.weight, '7kg')
  assert.equal(loads(run(sheets, {}, { load: '%' }))[0]!.intensity_percent, 7)
})

test('Excel percentages, times and reps turned into dates come back as typed', () => {
  const sheets = workbook({ P: [
    ['Exercise', 'Sets', 'Reps', 'Load', 'Rest'],
    ['Squat', 3, 46303, 0.7, 0.0625], // 8 Oct 2026, 70%, 1:30
    ['Bench', 3, 46244, 0.825, 0.0625], // 10 Aug 2026
  ] }, ws => {
    for (const r of [2, 3]) {
      ws[`C${r}`]!.z = 'd-mmm'
      ws[`D${r}`]!.z = '0%'
      ws[`E${r}`]!.z = 'h:mm'
    }
  })
  const out = run(sheets)
  const [squat, bench] = session(out, 0, 0, 0).exercises
  assert.deepEqual(squat, { name: 'Squat', sets: '3', reps: '8-10', intensity_percent: 70, rest_seconds: 90 })
  assert.equal(bench!.reps, '8-10')
  assert.equal(bench!.intensity_percent, 82.5)
  assert.match(out.issues[0]!.message, /turned reps into a date/)
  assert.equal(out.issues[0]!.rows.length, 2)
})

test('fractions under a % header are percentages; what does not fit goes to notes word for word', () => {
  const pct = run(workbook({ P: [['Exercise', 'Sets', '%1RM'], ['Squat', 3, 0.7], ['Bench', 3, 1]] }))
  assert.deepEqual(session(pct, 0, 0, 0).exercises.map(e => e.intensity_percent), [70, 100])
  const out = run(csv('Exercise,Sets,Load (%)\nSquat,3,70-75\nPull-up,3,BW\nSled,3,110\nBench,3,80'))
  const ex = session(out, 0, 0, 0).exercises
  assert.deepEqual(ex.map(e => e.notes), ['Load: 70-75%', 'Load: BW', 'Load: 110%', undefined])
  assert.deepEqual(ex.map(e => e.intensity_percent), [undefined, undefined, undefined, 80])
})

test('title rows above and between tables set the block, week and session', () => {
  const head = ['Exercise', 'Sets', 'Reps', 'Weight', 'Rest']
  const out = run(workbook({ P: [
    ['Off-season plan'], [],
    ['Block 1 — GPP'], [],
    ['Week 1 — Session 1: Upper'], head, ['--- Warm-up ---'], ['Band pull-apart', 2, 15], ['--- Main ---'], ['Bench', 4, 8, '70%', '90s'], [],
    ['Week 1 — Session 2: Lower'], head, ['Squat', 4, 6, '100 kg', '2 min'], [],
    ['Block 2 — SPP'],
    ['Week 1 — Session 1: Upper'], head, ['Bench', 5, 3, '85%', '3 min'],
  ] }))
  assert.deepEqual(out.result.blocks.map(b => b.name), ['Block 1 — GPP', 'Block 2 — SPP'])
  assert.equal(out.result.detectedPlanType, 'season_plan')
  const upper = session(out, 0, 0, 0)
  assert.equal(upper.name, 'Session 1: Upper')
  assert.deepEqual(upper.exercises.map(e => e.name), ['Warm-up', 'Band pull-apart', 'Main', 'Bench'])
  assert.equal(session(out, 0, 0, 1).exercises[0]!.weight, '100kg')
  assert.deepEqual(out.dayLabels.map(d => d.weekday), [1, 2])
  const oneTab = run(workbook({ 'Block 2 sessions': [['Exercise', 'Sets'], ['Squat', 3]] }))
  assert.equal(oneTab.result.blocks[0]!.name, 'Block 2 sessions')
})

test('blank and merged cells carry on; repeated weeks and days are filled in', () => {
  const out = run(workbook({ P: [
    ['Week', 'Day', 'Exercise', 'Sets', 'Reps'],
    ['1-3', 'Mon/Thu', 'Squat', 3, 5],
    [null, null, 'Bench', 3, 5],
    [5, 'Tuesday - Speed', 'Sprint', 6, 1],
    [null, 'Sunday', 'Rest'],
  ] }))
  const weeks = out.result.blocks[0]!.weeks
  assert.deepEqual(weeks.map(w => w.workouts.map(s => s.dayOfWeek)), [[1, 4], [1, 4], [1, 4], [], [2]])
  assert.equal(weeks[4]!.workouts[0]!.name, 'Speed')
  assert.equal(weeks[0]!.workouts[1]!.exercises.length, 2)
  assert.match(out.issues[0]!.message, /weeks with no sessions/)
})

test('Day 1, 2, 3 can be placed on weekdays; dates set weeks and the start', () => {
  const sheet = workbook({ P: [['Week', 'Day', 'Exercise', 'Sets'], [1, 1, 'Squat', 3], [1, 2, 'Bench', 3], [2, 1, 'Squat', 4]] })
  assert.deepEqual(run(sheet).dayLabels, [{ label: '1', weekday: 1 }, { label: '2', weekday: 4 }])
  const out = run(sheet, { dayMap: { 2: 6 } })
  assert.deepEqual(out.result.blocks[0]!.weeks[0]!.workouts.map(s => [s.name, s.dayOfWeek]), [['Day 1', 1], ['Day 2', 6]])
  const weekdayNumbers = workbook({ P: [['Day', 'Exercise', 'Sets'], [1, 'Squat', 3], [2, 'Bench', 3], [4, 'Row', 3]] })
  assert.deepEqual(run(weekdayNumbers).dayLabels.map(d => d.weekday), [1, 2, 4])

  const dated = run(workbook({ P: [['Date', 'Exercise', 'Sets'], [46387, 'Squat', 3], [46393, 'Bench', 3]] }, ws => {
    ws.A2!.z = ws.A3!.z = 'd/m/yyyy' // Thu 31 Dec 2026, Wed 6 Jan 2027
  }))
  assert.equal(dated.result.startDate, '2026-12-28')
  assert.deepEqual(dated.result.blocks[0]!.weeks.map(w => w.workouts[0]!.dayOfWeek), [4, 3])
})

test('one tab per week, sets × reps together, supersets, and rows with no name', () => {
  const head = ['Day', 'Order', 'Exercise', 'Sets x Reps', 'Comments']
  const out = run(workbook({
    'Week 1': [head, ['Mon', 'A1', 'Squat', '3x5 @ 80%', 'Fast up'], ['', 'A2', 'Jump', '3 x 4'], ['', 'B1', 'Run', '5×30m'], ['', '', '', '2x100m']],
    'Week 2': [head, ['Mon', 'A1', 'Squat', '3x3 @ RPE 8']],
  }))
  assert.equal(out.result.durationWeeks, 2)
  const ex = session(out, 0, 0, 0).exercises
  assert.deepEqual(ex[0], { name: 'Squat', sets: '3', reps: '5', intensity_percent: 80, notes: 'Fast up', superset_group: 'A' })
  assert.deepEqual(ex.map(e => e.superset_group), ['A', 'A', undefined, undefined])
  assert.deepEqual([ex[2]!.distance_meters, ex[3]!.name, ex[3]!.distance_meters], [30, 'Run', 100])
  assert.equal(session(out, 0, 1, 0).exercises[0]!.rpe, 8)
  assert.deepEqual(out.issues.map(i => i.rows), [['Week 1 row 5']])
})

test('weeks side by side are spotted, and a second Reps column is not merged into the first', () => {
  const m = matchSheet(workbook({ P: [['Exercise', 'Sets', 'Reps', 'Sets', 'Reps'], ['Squat', 3, 5, 4, 5]] })[0]!)!
  assert.equal(looksSideBySide(m), true)
  assert.deepEqual(m.columns.map(c => c.field), ['exercise', 'sets', 'reps', 'skip', 'skip'])
})

test('the coach\'s shorthand is expanded and kept', () => {
  const out = run(csv('Exercise,Sets\nPP,3'), { glossary: { PP: 'Push Press' } })
  assert.deepEqual(session(out, 0, 0, 0).exercises, [{ name: 'Push Press', raw_name: 'PP', sets: '3' }])
})

test('the downloadable template: Example tab imports exactly, empty Program tab has no exercises', () => {
  const file = readFileSync(new URL('../public/templates/import-template.xlsx', import.meta.url))
  const sheets = readSheets(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, 't.xlsx')
  assert.deepEqual(sheets.map(s => s.name), ['Program', 'Example', 'How to fill it in'])
  assert.equal(run([sheets[0]!]).exercises, 0)
  const out = run([sheets[1]!])
  assert.ok(out.match.columns.every(c => c.field !== 'skip'))
  assert.deepEqual([out.needUnit, out.issues, out.sessions, out.exercises], [[], [], 4, 7])
  assert.deepEqual(session(out, 0, 0, 1).exercises, [
    { name: 'Main', is_section_header: true },
    { name: 'Back squat', sets: '4', reps: '6', intensity_percent: 75, rest_seconds: 180, tempo: '3010' },
    { name: 'Accessories', is_section_header: true },
    { name: 'Split squat', sets: '3', reps: '8 each side', weight: '20kg', rpe: 8, superset_group: 'A' },
    { name: 'Side plank', sets: '3', duration_seconds: 45, rest_seconds: 60, notes: 'Each side', superset_group: 'A' },
  ])
  // …and reaches the athlete's workout intact
  const row = exerciseRowsFromSession('w', session(out, 0, 0, 1).exercises)[3]!
  assert.deepEqual([row.weight_kg, row.rpe, row.superset_group], [20, 8, 1])
})

test('a match is remembered for the same layout', () => {
  const store = new Map<string, string>()
  ;(globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) }
  const sheet = csv('Exercise,Sets,Kraft\nSquat,3,80')[0]!
  const first = matchSheet(sheet)!
  assert.equal(applySavedMatch('coach', first), false)
  Object.assign(first.columns[2]!, { field: 'load', unit: 'kg' })
  saveMatch('coach', first)
  const next = matchSheet(sheet)!
  assert.equal(applySavedMatch('coach', next), true)
  assert.deepEqual([next.columns[2]!.field, next.columns[2]!.unit], ['load', 'kg'])
  assert.equal(applySavedMatch('someone else', matchSheet(sheet)!), false)
})

test('single values', () => {
  const s = (t: string, u?: string) => parseSeconds({ text: t }, u)
  assert.deepEqual([s('1:52.5'), s('2m30s'), s("2'"), s('45"'), s('60-90 s')], [
    { seconds: 112.5, exact: true }, { seconds: 150, exact: true }, { seconds: 120, exact: true }, { seconds: 45, exact: true }, { seconds: 90, exact: false }])
  assert.deepEqual([s('90'), s('2', 'min'), s('full')], ['unit', { seconds: 120, exact: true }, null])
  assert.deepEqual(parseLoad({ text: '@8.5' }), { rpe: 8.5 })
  assert.deepEqual(parseLoad({ text: '225 lbs' }), { weight: '225lb' })
  assert.equal(parseLoad({ text: '+15kg' }), null)
  assert.deepEqual(parseLabel('Wk 2 Day 3 - Tempo'), { week: '2', day: 'Day 3', session: 'Tempo' })
  assert.equal(parseLabel('Sunrise run'), null)
  assert.equal(parseLabel('Monster walk'), null)
})

test('sets written with the work are split, and a coach\'s own day labels stay in the session name', () => {
  const out = run(csv('Day,Session,Drill,Work,Recovery\nMD-4,Strength,4v4 + GKs,6 x 3 min,2 min\n,,Sprint,6 x 20 m,2 min\n,,Rondo,12 min,\n,,Hold,3 x 30-45 sec,\nMonday,Gym,Squat,,\nDay 5,Easy,Jog,20 min,'))
  const [md, mon, five] = ['MD-4: Strength', 'Gym', 'Easy'].map(n => out.result.blocks[0]!.weeks[0]!.workouts.find(w => w.name === n)!)
  const [game, sprint, rondo, hold] = md!.exercises
  assert.deepEqual([game!.sets, game!.duration_seconds, game!.rest_seconds, game!.notes], ['6', 180, 120, undefined])
  assert.deepEqual([sprint!.sets, sprint!.distance_meters, sprint!.duration_seconds], ['6', 20, undefined])
  assert.deepEqual([rondo!.sets, rondo!.duration_seconds], [undefined, 720])
  assert.deepEqual([hold!.sets, hold!.notes], [undefined, 'Work: 3 x 30-45 sec'], 'a range is kept as written')
  assert.ok(mon && five)
})
