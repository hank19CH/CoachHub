/**
 * Sheet import, step 3: matched rows → the ImportResult the review screen and save step use.
 *
 * Rules:
 *  - Values are copied, never interpreted. What doesn't fit a field ("70-75%", "walk back") goes
 *    into the exercise's notes word for word, because athletes only receive the structured fields.
 *  - A bare number with no unit is never guessed: the column is reported in `needUnit`.
 *  - Anything left out or repaired is reported in `issues` with its row number.
 */
import type { ImportExercise, ImportResult, ImportWorkout } from '@/types/import'
import { mondayOf } from '../../utils/dates'
import type { Sheet, SheetCell } from './readSheets'
import { isNotesHeader, isRepeatedHeader, type SheetColumn, type SheetField, type SheetMatch } from './matchColumns'

export interface BuildOptions {
  programName: string
  /** Weekday (1 = Monday) for each day label that isn't a weekday name */
  dayMap?: Record<string, number>
  /** Values of the "choose which rows" column to leave out */
  excluded?: string[]
  /** The coach's shorthand: { PP: 'Push Press' } */
  glossary?: Record<string, string>
}

export interface DayLabel {
  label: string
  weekday: number
}

export interface ImportIssue {
  message: string
  rows: string[]
}

/** "No exercise name, so the row was left out (row 4, row 9 and 12 more)." */
export function issueText({ message, rows }: ImportIssue, max = 6): string {
  const more = rows.length - max
  return `${message} (${rows.slice(0, max).join(', ')}${more > 0 ? ` and ${more} more` : ''}).`
}

export interface BuildOutput {
  result: ImportResult
  sessions: number
  exercises: number
  /** Day labels the coach may want to place on a weekday */
  dayLabels: DayLabel[]
  filterValues: string[]
  /** Columns holding bare numbers whose unit is unknown */
  needUnit: number[]
  issues: ImportIssue[]
}

// ─── Reading single values ──────────────────────────────────────────

const NUM = String.raw`(\d+(?:\.\d+)?)`
const RANGE = String.raw`\d+(?:\.\d+)?\s*(?:-|–|—|to)\s*\d+(?:\.\d+)?`
const isRange = (t: string) => new RegExp(`^${RANGE}$`, 'i').test(t)
const round = (n: number, dp = 2) => Math.round(n * 10 ** dp) / 10 ** dp
const bare = (c: SheetCell) => c.number ?? (/^\d+(\.\d+)?$/.test(c.text) ? Number(c.text) : undefined)

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
/**
 * Excel turns "8-10" into 8 October or 10 August depending on the computer's region. Ranges run
 * low to high, so the day and month in order give back what was typed either way.
 */
function dateToRange(c: SheetCell): string | null {
  let pair = c.date && [c.date.m, c.date.d]
  const text = c.text.match(/^(\d{1,2})[- ]([a-z]{3})$/i) // the same cell saved to CSV
  if (!pair && text) {
    const month = MONTHS.indexOf(text[2]!.toLowerCase()) + 1
    if (month) pair = [month, Number(text[1])]
  }
  return pair ? `${Math.min(...pair)}-${Math.max(...pair)}` : null
}

/** Seconds from "90", "90s", "2 min", "1:30", "2m30s", "2-3 min". `exact` is false for a range (upper end used). */
export function parseSeconds(c: SheetCell, unit?: string): { seconds: number; exact: boolean } | 'unit' | null {
  const by = (u: string | undefined) => (u?.startsWith('m') || u === "'" ? 60 : 1)
  const n = bare(c)
  if (n !== undefined) return unit ? { seconds: round(n * by(unit)), exact: true } : 'unit'
  const t = c.text.toLowerCase()
  const clock = t.match(/^(?:(\d+):)?(\d+):(\d{2}(?:\.\d+)?)$/)
  if (clock) return { seconds: round(Number(clock[1] ?? 0) * 3600 + Number(clock[2]) * 60 + Number(clock[3])), exact: true }
  const U = String.raw`(s|secs?|seconds?|"|m|mins?|minutes?|')`
  const both = t.match(new RegExp(`^${NUM}\\s*(?:m|mins?|minutes?|')\\s*${NUM}\\s*(?:s|secs?|seconds?|")?$`))
  if (both) return { seconds: round(Number(both[1]) * 60 + Number(both[2])), exact: true }
  const one = t.match(new RegExp(`^${NUM}\\s*${U}$`))
  if (one) return { seconds: round(Number(one[1]) * by(one[2])), exact: true }
  const range = t.match(new RegExp(`^${NUM}\\s*(?:-|–|—|to)\\s*${NUM}\\s*${U}?$`))
  if (range) {
    const u = range[3] ?? unit
    return u ? { seconds: round(Number(range[2]) * by(u)), exact: false } : 'unit'
  }
  return null
}

const METRES: Record<string, number> = { m: 1, km: 1000, yd: 0.9144, mi: 1609.344 }
export function parseMetres(c: SheetCell, unit?: string): { metres: number; exact: boolean } | 'unit' | null {
  const n = bare(c)
  if (n !== undefined) return unit ? { metres: round(n * METRES[unit]!), exact: unit === 'm' || unit === 'km' } : 'unit'
  const m = c.text.toLowerCase().match(new RegExp(`^${NUM}\\s*(m|metres?|meters?|km|yds?|yards?|mi|miles?)$`))
  if (!m) return null
  const u = m[2]!.startsWith('k') ? 'km' : m[2]!.startsWith('y') ? 'yd' : m[2]!.startsWith('mi') ? 'mi' : 'm'
  return { metres: round(Number(m[1]) * METRES[u]!), exact: u === 'm' || u === 'km' }
}

type Load = Pick<ImportExercise, 'intensity_percent' | 'weight' | 'rpe'>
export function parseLoad(c: SheetCell, unit?: string, fractions = false): Load | 'unit' | null {
  const pct = (n: number) => (n > 0 && n <= 100 ? { intensity_percent: round(n) } : null) // the database allows up to 100
  const rpe = (n: number) => (n >= 1 && n <= 10 ? { rpe: n } : null)
  if (c.percent !== undefined) return pct(c.percent)
  const n = bare(c)
  if (n !== undefined) {
    if (!unit) return 'unit'
    if (unit === '%') return pct(fractions ? n * 100 : n)
    return unit === 'rpe' ? rpe(n) : { weight: `${n}${unit}` }
  }
  if (isRange(c.text) && !unit) return 'unit'
  const t = c.text.toLowerCase()
  const p = t.match(new RegExp(`^@?\\s*${NUM}\\s*%(?:\\s*(?:of\\s*)?(?:1\\s*)?rm)?$`))
  if (p) return pct(Number(p[1]))
  const w = t.match(new RegExp(`^@?\\s*${NUM}\\s*(kgs?|lbs?|pounds?)$`))
  if (w) return { weight: `${Number(w[1])}${w[2]!.startsWith('k') ? 'kg' : 'lb'}` }
  const r = t.match(new RegExp(`^(?:@?\\s*rpe\\s*@?|@)\\s*${NUM}$`)) ?? t.match(new RegExp(`^${NUM}\\s*rpe$`))
  return r ? rpe(Number(r[1])) : null
}

// ─── Reading labels ─────────────────────────────────────────────────

const WEEKDAY = /\b(mon|tue|wed|thu|fri|sat|sun)(?:s|rs?|r?s?day|nesday|urday)?\b/gi
const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
const weekdays = (t: string) => [...t.matchAll(WEEKDAY)].map(m => DAY_KEYS.indexOf(m[1]!.toLowerCase()) + 1)
const SEP = String.raw`[\s:|,–—-]*`
const WEEK = new RegExp(String.raw`^(?:weeks?|wks?|w)\s*\.?\s*#?\s*(\d+(?:\s*(?:-|–|—|to|,|&|and)\s*\d+)*)\b`, 'i')

function weekNumbers(list: string): number[] {
  const range = list.match(/^(\d+)\s*(?:-|–|—|to)\s*(\d+)$/i)
  if (range) {
    const [a, b] = [Number(range[1]), Number(range[2])]
    if (b >= a && b - a < 52) return Array.from({ length: b - a + 1 }, (_, i) => a + i)
  }
  return (list.match(/\d+/g) ?? []).map(Number)
}

interface Labels { block?: string; week?: string; day?: string; session?: string }

/** Title rows such as "Block 1 — GPP", "Week 1 — Session 1: Upper", "Monday - Speed" */
export function parseLabel(text: string): Labels | null {
  if (/^(block|phase|mesocycle|meso)\b/i.test(text)) return { block: text }
  const out: Labels = {}
  let rest = text
  const week = rest.match(WEEK)
  if (week) {
    out.week = week[1]
    rest = rest.slice(week[0].length).replace(new RegExp(`^${SEP}`), '')
  }
  const day = rest.match(/^day\s*\d+\b/i) ?? rest.match(new RegExp(`^${WEEKDAY.source}`, 'i'))
  if (day) {
    out.day = day[0]
    rest = rest.slice(day[0].length).replace(new RegExp(`^${SEP}`), '')
    if (rest) out.session = rest
  } else if (/^(session|workout)\s*(\d|[:–—-])/i.test(rest)) {
    out.session = rest.replace(/^(session|workout)\s*[:–—-]\s*/i, '')
  } else if (!week) {
    return null
  }
  return out
}

const SECTION = /^(warm[- ]?up|cool[- ]?down|main( set| work| lifts?)?|accessor(y|ies)( work)?|finisher|activation|mobility|plyos?|plyometrics)$/i
const REST_DAY = /^(rest|off|rest day|day off|off day)$/i

// ─── Building ───────────────────────────────────────────────────────

interface Row {
  block: string
  week: string
  day: string
  session: string
  exercise: ImportExercise
  order?: string
}

const PRESCRIPTION: SheetField[] = ['sets', 'reps', 'sets_reps', 'load', 'rpe', 'distance', 'duration', 'target_time', 'tempo']

export function buildProgram(sheets: Sheet[], match: SheetMatch, opts: BuildOptions): BuildOutput {
  const issues = new Map<string, string[]>()
  const report = (message: string, where: string) => issues.set(message, [...(issues.get(message) ?? []), where])
  const needUnit = new Set<number>()
  const filterValues = new Set<string>()
  const col = (f: SheetField) => match.columns.find(c => c.field === f)
  const noteCols = match.columns.filter(c => c.field === 'notes')
  const loadCol = col('load')
  const rows: Row[] = []
  let firstDate: string | undefined

  // "0.7" under a "%" header means 70%, but only if the whole column is written that way
  const loads = loadCol ? sheets.flatMap(s => s.rows.slice(match.headerRow + 1).flatMap(r => { const c = r[loadCol.index]; return (c && bare(c)) ?? [] })) : []
  const fractions = loads.length > 0 && loads.every(n => n <= 1.2)

  for (const sheet of sheets) {
    const header = sheet.rows[match.headerRow]!
    const ctx = { block: '', week: '', day: '', session: '', part: '' }
    /** A new block, week, day or session clears everything below it */
    const levels = ['block', 'week', 'day', 'session', 'part'] as const
    const set = (level: (typeof levels)[number], value: string | undefined) => {
      if (value === undefined || ctx[level] === value) return
      ctx[level] = value
      for (const lower of levels.slice(levels.indexOf(level) + 1)) ctx[lower] = ''
    }
    const setLabels = (l: Labels) => { set('block', l.block); set('week', l.week); set('day', l.day); set('session', l.session) }

    const fromTab = parseLabel(sheet.name)
    if (fromTab) setLabels(fromTab)
    else if (sheets.length > 1 && !col('block')) set('block', sheet.name)

    let previous: Row | null = null
    sheet.rows.forEach((cells, r) => {
      if (r === match.headerRow || isRepeatedHeader(cells, header)) return
      const where = sheet.rowNames?.[r] ?? (sheets.length > 1 ? `${sheet.name} row ${r + 1}` : `row ${r + 1}`)
      const filled = cells.flatMap((c, i) => (c ? [{ c, i }] : []))
      if (!filled.length) return
      const at = (f: SheetField) => { const k = col(f); return k ? cells[k.index] ?? null : null }

      // Rows with one cell are titles, section names, or an exercise with no numbers
      if (filled.length === 1) {
        const { c, i } = filled[0]!
        const labels = c.date || c.number !== undefined ? null : parseLabel(c.text)
        if (labels) return setLabels(labels)
        if (r < match.headerRow) return
        const field = match.columns.find(k => k.index === i)?.field
        const isExercise = field === 'exercise'
        const dressed = /^[-=*_\s]{2,}.*[-=*_]{2,}$|:$/.test(c.text)
        if ((isExercise && (dressed || SECTION.test(c.text))) || field === 'skip' || !field) {
          return set('part', c.text.replace(/^[-=*_\s]+|[-=*_:\s]+$/g, '') || c.text)
        }
      }
      if (r < match.headerRow) return

      const filter = at('filter')?.text
      if (filter) {
        filterValues.add(filter)
        if (opts.excluded?.includes(filter)) return
      }

      // Where the row belongs; blank cells carry on from the row above
      set('block', at('block')?.text)
      const week = at('week')
      if (week) {
        const range = dateToRange(week)
        if (range) report(`Excel had turned a week range into a date. Read as weeks ${range}`, where)
        set('week', range ?? parseLabel(week.text)?.week ?? week.text)
      }
      const day = at('day')
      if (day?.date) {
        const iso = `${day.date.y}-${String(day.date.m).padStart(2, '0')}-${String(day.date.d).padStart(2, '0')}`
        if (!firstDate || iso < firstDate) firstDate = iso
        set('day', iso)
      } else if (day) {
        const labels = parseLabel(day.text)
        // "Mon/Wed/Fri" stays whole; "Monday - Speed" gives a day and a session name
        const several = weekdays(day.text).length > 1
        set('day', !several && labels?.day ? labels.day : day.text)
        if (!several && labels?.session && !col('session')) set('session', labels.session)
      }
      set('session', at('session')?.text)
      set('part', at('part')?.text)

      const name = at('exercise')?.text
      const hasWork = PRESCRIPTION.some(f => at(f))
      const same = previous && previous.block === ctx.block && previous.week === ctx.week && previous.day === ctx.day && previous.session === ctx.session
      if (!name) {
        const note = noteCols.flatMap(k => cells[k.index]?.text ?? []).join('. ')
        if (!hasWork && !note) return // only a week, day or section on this row
        if (!same) return report('No exercise name, so the row was left out', where)
        if (!hasWork) {
          previous!.exercise.notes = [previous!.exercise.notes, note].filter(Boolean).join('. ')
          return
        }
        report('No exercise name, so read as more sets of the exercise above', where)
      }

      const ex: ImportExercise = { name: name ?? previous!.exercise.raw_name ?? previous!.exercise.name }
      const full = opts.glossary?.[ex.name.toUpperCase()]
      if (full && full !== ex.name) { ex.raw_name = ex.name; ex.name = full }
      const notes: string[] = []
      const keep = (k: SheetColumn, text: string) => notes.push(`${k.header.replace(/\s*[([].*$/, '')}: ${text}`)
      const withUnit = (text: string, unit?: string) => (unit && isRange(text) ? `${text}${unit === '%' ? '%' : ` ${unit === 'rpe' ? 'RPE' : unit}`}` : text)

      for (const k of match.columns) {
        const c = cells[k.index]
        if (!c) continue
        switch (k.field) {
          case 'sets':
          case 'reps': {
            const range = dateToRange(c)
            if (range) report(`Excel had turned ${k.field} into a date. Read as a range such as ${range}`, where)
            ex[k.field] = range ?? c.text
            break
          }
          case 'sets_reps': readSetsReps(c.text, ex, notes, t => keep(k, t)); break
          case 'load': {
            const v = parseLoad(c, k.unit, fractions)
            if (v === 'unit') needUnit.add(k.index)
            else if (v) Object.assign(ex, v)
            else {
              const n = bare(c)
              keep(k, n !== undefined && k.unit === '%' ? `${round(fractions ? n * 100 : n)}%` : withUnit(c.text, k.unit))
              if (c.date) report('A load is stored as a date in Excel. Check its note', where)
            }
            break
          }
          case 'rpe': {
            const v = parseLoad(c, 'rpe')
            if (v && v !== 'unit' && v.rpe) ex.rpe = v.rpe
            else notes.push(`RPE: ${dateToRange(c) ?? c.text}`)
            break
          }
          case 'distance': {
            const v = parseMetres(c, k.unit)
            if (!v && !at('sets') && SETS_OF.test(c.text)) readSetsReps(c.text, ex, notes, t => keep(k, t))
            else if (v === 'unit') needUnit.add(k.index)
            else {
              if (v) ex.distance_meters = v.metres
              if (!v?.exact) keep(k, bare(c) !== undefined ? `${c.text} ${k.unit}` : c.text)
            }
            break
          }
          case 'duration':
          case 'target_time':
          case 'rest': {
            const v = parseSeconds(c, k.unit)
            if (k.field === 'duration' && !v && !at('sets') && SETS_OF.test(c.text)) { readSetsReps(c.text, ex, notes, t => keep(k, t)); break }
            if (v === 'unit') { needUnit.add(k.index); break }
            const key = k.field === 'rest' ? 'rest_seconds' : k.field === 'duration' ? 'duration_seconds' : 'target_time_seconds'
            // Work and rest times are stored in whole seconds
            const whole = !v || k.field === 'target_time' || Number.isInteger(v.seconds)
            if (v) ex[key] = v.seconds
            if (!v?.exact || !whole) keep(k, bare(c) !== undefined ? `${c.text} ${k.unit}` : withUnit(c.text, k.unit))
            if (v && k.field === 'rest' && v.seconds > 1800) report('Rest is over 30 minutes. Check the unit', where)
            break
          }
          case 'tempo':
            if (c.date) report('Excel had turned a tempo into a date. Check it', where)
            ex.tempo = c.text
            break
          case 'category': ex.category = c.text; break
          case 'notes': notes.push(isNotesHeader(k.header) ? c.text : `${k.header}: ${c.text}`); break
        }
      }
      if (notes.length) ex.notes = notes.join('. ')

      const here = { block: ctx.block, week: ctx.week, day: ctx.day, session: ctx.session }
      if (ctx.part && ctx.part !== lastPart(rows, here)) {
        rows.push({ ...here, exercise: { name: ctx.part, is_section_header: true } })
      }
      previous = { ...here, exercise: ex, order: at('order')?.text }
      rows.push(previous)
    })
  }

  return assemble(rows, opts, { issues, report, needUnit, filterValues, firstDate })
}

const key = (r: Pick<Row, 'block' | 'week' | 'day' | 'session'>) => [r.block, r.week, r.day, r.session].join('\u0000')

function lastPart(rows: Row[], here: Pick<Row, 'block' | 'week' | 'day' | 'session'>): string | undefined {
  for (let i = rows.length - 1; i >= 0; i--) {
    if (key(rows[i]!) === key(here) && rows[i]!.exercise.is_section_header) return rows[i]!.exercise.name
  }
}

/** Sets written with the work, such as "6 x 3 min" or "6 x 20 m" in a Work column */
const SETS_OF = new RegExp(`^\\d+\\s*[x×✕]\\s*${NUM}\\s*(m|metres?|meters?|km|s|secs?|seconds?|"|mins?|minutes?)$`, 'i')

/** "4x6", "3 x 8-10 @ 70%", "5×30m", "3x30s" */
function readSetsReps(text: string, ex: ImportExercise, notes: string[], keep: (t: string) => void) {
  const [work, load] = text.split(/\s*@\s*/, 2)
  const m = work!.match(new RegExp(`^(${RANGE}|\\d+)\\s*[x×✕]\\s*(.+)$`, 'i'))
  if (!m) return keep(text)
  ex.sets = m[1]!.trim()
  const cell = { text: m[2]!.trim() }
  const metres = /\d\s*(m|metres?|meters?|km|yds?|yards?|miles?)$/i.test(cell.text) ? parseMetres(cell) : null
  const seconds = /\d\s*(s|secs?|seconds?|"|mins?|minutes?)$/i.test(cell.text) ? parseSeconds(cell) : null
  if (metres && metres !== 'unit' && metres.exact) ex.distance_meters = metres.metres
  else if (seconds && seconds !== 'unit' && seconds.exact) ex.duration_seconds = seconds.seconds
  else ex.reps = cell.text
  if (load) {
    const v = parseLoad({ text: load })
    if (v && v !== 'unit') Object.assign(ex, v)
    else notes.push(`Load: ${load}`)
  }
}

interface Findings {
  issues: Map<string, string[]>
  report: (message: string, where: string) => void
  needUnit: Set<number>
  filterValues: Set<string>
  firstDate?: string
}

/** Default weekdays for a number of training days a week. The coach can change them. */
const SPREAD: Record<number, number[]> = { 2: [1, 4], 3: [1, 3, 5], 4: [1, 2, 4, 5] }

const DAY_MS = 86_400_000
const utc = (iso: string) => Date.parse(`${iso}T00:00:00Z`)
const isIso = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s)

function assemble(rows: Row[], opts: BuildOptions, found: Findings): BuildOutput {
  const start = found.firstDate ? mondayOf(found.firstDate) : undefined
  const dayLabels = new Map<string, DayLabel>()
  const seenInWeek = new Map<string, string[]>()

  // "Day 1, 2, 3" counts sessions, not weekdays, so space them out. "Day 1, 2, 4" already names weekdays.
  const dayNumber = (r: Row) => Number(r.day.match(/^(?:day|d)?\s*(\d+)$/i)?.[1] ?? 0)
  const numbers = new Set(rows.map(dayNumber).filter(Boolean))
  const spread = Math.max(0, ...numbers) === numbers.size ? SPREAD[numbers.size] : undefined

  /** Weeks and weekdays a row is trained on */
  const place = (r: Row): { weeks: string[]; days: number[] } => {
    let weeks = /^[\d\s,&–—-]+$|^\d+\s*(to|and)\s*\d+$/i.test(r.week) ? weekNumbers(r.week).map(String) : [r.week || '1']
    if (isIso(r.day)) {
      const offset = Math.round((utc(r.day) - utc(start!)) / DAY_MS)
      return { weeks: r.week ? weeks : [String(Math.floor(offset / 7) + 1)], days: [(offset % 7) + 1] }
    }
    const named = weekdays(r.day)
    if (named.length) return { weeks, days: [...new Set(named)] }

    const label = r.day || r.session
    const n = dayNumber(r)
    if (n > 7 && !r.week) weeks = [String(Math.ceil(n / 7))] // days numbered straight through
    if (n > 7) return { weeks, days: [((n - 1) % 7) + 1] }

    const week = `${r.block}\u0000${r.week}`
    const seen = seenInWeek.get(week) ?? []
    if (!seen.includes(label)) seenInWeek.set(week, [...seen, label])
    if (!dayLabels.has(label)) {
      const position = Math.min(7, seenInWeek.get(week)!.indexOf(label) + 1)
      dayLabels.set(label, { label, weekday: opts.dayMap?.[label] ?? spread?.[n - 1] ?? (n || position) })
    }
    return { weeks, days: [dayLabels.get(label)!.weekday] }
  }

  // block → week label → sessions
  const blocks = new Map<string, Map<string, Map<string, ImportWorkout>>>()
  for (const r of rows) {
    const { weeks, days } = place(r)
    for (const w of weeks) {
      for (const d of days) {
        const block = blocks.get(r.block) ?? blocks.set(r.block, new Map()).get(r.block)!
        const week = block.get(w) ?? block.set(w, new Map()).get(w)!
        const id = `${d}\u0000${r.day}\u0000${r.session}`
        const dayName = isIso(r.day) || !r.day ? '' : /^\d+$/.test(r.day) ? `Day ${r.day}` : r.day
        // "MD-4" or "Day A" means something to the coach, so it stays in front of the session name
        const ownLabel = dayName && r.session && !dayNumber(r) && !weekdays(r.day).length ? `${dayName}: ${r.session}` : ''
        const session = week.get(id) ?? week.set(id, {
          name: ownLabel || r.session || (days.length > 1 ? '' : dayName) || `Session ${week.size + 1}`,
          dayOfWeek: d,
          exercises: [],
        }).get(id)!
        const letter = r.order?.match(/^([a-z])\s*[.-]?\s*\d+$/i)?.[1]?.toUpperCase() ?? r.order?.match(/^(\d+)\s*[a-z]$/i)?.[1]
        session.exercises.push({ ...r.exercise, ...(letter ? { superset_group: letter } : {}) })
      }
    }
  }

  let sessions = 0
  let exercises = 0
  const outBlocks = [...blocks].map(([name, weekMap], bi) => {
    // Number the weeks from 1. A gap (1, 2, 4) stays as an empty week so dates don't move.
    const numbers = [...weekMap.keys()].map(Number)
    const numeric = numbers.every(n => Number.isInteger(n) && n > 0)
    const first = numeric ? Math.min(...numbers) : 1
    const span = numeric ? Math.max(...numbers) - first + 1 : weekMap.size
    const keepGaps = numeric && span <= 60
    const ordered = numeric ? [...weekMap].sort((a, b) => Number(a[0]) - Number(b[0])) : [...weekMap]
    const weeks = Array.from({ length: keepGaps ? span : weekMap.size }, (_, i) => ({ weekNumber: i + 1, name: undefined as string | undefined, workouts: [] as ImportWorkout[] }))
    ordered.forEach(([label, sessionMap], i) => {
      const week = weeks[keepGaps ? Number(label) - first : i]!
      if (!numeric) week.name = label
      else if (Number(label) !== week.weekNumber) week.name = `Week ${label} in your sheet`
      week.workouts = [...sessionMap.values()]
        .filter(s => !s.exercises.every(e => e.is_section_header || REST_DAY.test(e.name)))
        .sort((a, b) => a.dayOfWeek - b.dayOfWeek)
      for (const s of week.workouts) {
        // A letter used once is only a label, not a superset
        const uses = new Map<string, number>()
        for (const e of s.exercises) if (e.superset_group) uses.set(e.superset_group, (uses.get(e.superset_group) ?? 0) + 1)
        for (const e of s.exercises) if (e.superset_group && uses.get(e.superset_group) === 1) delete e.superset_group
        sessions++
        exercises += s.exercises.filter(e => !e.is_section_header).length
      }
    })
    const empty = weeks.filter(w => !w.workouts.length).map(w => String(w.weekNumber + first - 1))
    if (empty.length) found.issues.set(`${name || 'The program'} has weeks with no sessions. They are kept as empty weeks`, empty.map(w => `week ${w}`))
    return { name: /^\d+$/.test(name) ? `Block ${name}` : name || `Block ${bi + 1}`, weeks }
  })

  return {
    result: {
      programName: opts.programName,
      durationWeeks: outBlocks.reduce((n, b) => n + b.weeks.length, 0),
      blocks: outBlocks,
      startDate: start,
      detectedPlanType: sessions === 1 ? 'single_session' : outBlocks.length > 1 ? 'season_plan' : 'block_plan',
    },
    sessions,
    exercises,
    dayLabels: [...dayLabels.values()],
    filterValues: [...found.filterValues],
    needUnit: [...found.needUnit],
    issues: [...found.issues].map(([message, where]) => ({ message, rows: where })),
  }
}
