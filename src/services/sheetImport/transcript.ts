/**
 * AI import: what Sonnet copied from a PDF, photo or messy sheet → the same rows a spreadsheet gives.
 *
 * Sonnet only copies text (see supabase/functions/smart-import/transcribe.ts). Everything it could
 * not read for certain is a question here, and the coach's answer goes in the table. From then on
 * the file is an ordinary sheet: matchColumns and buildProgram read the numbers and units.
 */
import type { Sheet, SheetCell, SheetRow } from './readSheets'

const SESSION_FIELDS = ['block', 'week', 'day', 'session'] as const
const ROW_FIELDS = ['section', 'order', 'exercise', 'sets', 'reps', 'load', 'distance', 'time', 'target', 'rest', 'rpe', 'tempo', 'notes'] as const
type SessionField = (typeof SESSION_FIELDS)[number]
type RowField = (typeof ROW_FIELDS)[number]

interface Unclear<F> { field: F; seen: string }

export type TranscriptRow = { exercise: string; unclear?: Unclear<RowField>[] } & Partial<Record<RowField, string>>
export type TranscriptSession = { rows: TranscriptRow[]; unclear?: Unclear<SessionField>[] } & Partial<Record<SessionField, string>>

export interface Transcript {
  program_name: string
  sessions: TranscriptSession[]
}

/** Headings matchColumns knows, so every column arrives matched */
const HEADINGS: Record<SessionField | RowField, string> = {
  block: 'Block', week: 'Week', day: 'Day', session: 'Session', section: 'Section', order: 'Order',
  exercise: 'Exercise', sets: 'Sets', reps: 'Reps', load: 'Load', distance: 'Distance', time: 'Time',
  target: 'Target', rest: 'Rest', rpe: 'RPE', tempo: 'Tempo', notes: 'Notes',
}

export interface Question {
  id: string
  /** Where it is in the program: "Week 1, Monday, Back Squat" */
  where: string
  /** What is being asked for: "Reps" */
  label: string
  /** What the AI made of it, if anything: "5 or 8" */
  seen: string
  /** Leaving it blank would put the exercise in the wrong place or lose it */
  required: boolean
}

const blank = (v: string | undefined) => !v?.trim()
const weekName = (w: string | undefined) => (blank(w) ? '' : /^\d/.test(w!.trim()) ? `Week ${w!.trim()}` : w!.trim())
const whereIs = (s: TranscriptSession, row?: TranscriptRow) =>
  [s.block, weekName(s.week), s.day, s.session, row?.exercise].filter(v => !blank(v)).join(', ')
const id = (s: number, field: string, r?: number) => [s, r ?? '', field].join(':')

/** Everything the coach has to settle before the program can be built */
export function findQuestions(t: Transcript): Question[] {
  const questions: Question[] = []
  // A session with no week or day, in a program that uses them, would silently join the one before it
  const used = (f: SessionField) => t.sessions.some(s => !blank(s[f]))
  t.sessions.forEach((s, si) => {
    for (const field of SESSION_FIELDS) {
      const seen = s.unclear?.find(u => u.field === field)?.seen
      const missing = blank(s[field]) && field !== 'session' && used(field)
      if (seen === undefined && !missing) continue
      const first = s.rows[0]?.exercise
      const where = whereIs({ ...s, [field]: '' }) || 'A session'
      questions.push({
        id: id(si, field),
        where: first ? `${where} (starts with ${first})` : where,
        label: field === 'session' ? 'Session name' : HEADINGS[field],
        seen: seen ?? '',
        required: field !== 'session',
      })
    }
    s.rows.forEach((row, ri) => {
      const marked = new Map((row.unclear ?? []).map(u => [u.field, u.seen]))
      if (blank(row.exercise) && !marked.has('exercise')) marked.set('exercise', '')
      for (const [field, seen] of marked) {
        const near = ri ? s.rows[ri - 1]!.exercise : ''
        questions.push({
          id: id(si, field, ri),
          where: blank(row.exercise) ? [whereIs(s), near && `after ${near}`].filter(Boolean).join(', ') || 'First exercise' : whereIs(s, row),
          label: HEADINGS[field],
          seen,
          required: field === 'exercise',
        })
      }
    })
  })
  return questions
}

function toCell(value: string | undefined): SheetCell | null {
  const text = value?.replace(/\s+/g, ' ').trim()
  if (!text) return null
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  return iso ? { text, date: { y: Number(iso[1]), m: Number(iso[2]), d: Number(iso[3]) } } : { text }
}

/** `answers` maps question ids to what the coach typed. An empty answer leaves the value out. */
export function toSheet(t: Transcript, answers: Record<string, string> = {}): Sheet {
  const value = (own: string | undefined, key: string) => answers[key] ?? own
  const table = t.sessions.flatMap((s, si) => {
    const place = Object.fromEntries(SESSION_FIELDS.map(f => [f, value(s[f], id(si, f))])) as Record<SessionField, string | undefined>
    // Without a name of its own, this session would take the name of the one before it
    if (blank(place.session) && t.sessions.some(o => !blank(o.session))) place.session = blank(place.day) ? `Session ${si + 1}` : place.day
    return s.rows.map((row, ri) => ({
      ...place,
      ...(Object.fromEntries(ROW_FIELDS.map(f => [f, value(row[f], id(si, f, ri))])) as Record<RowField, string | undefined>),
    }))
  })
  const fields = [...SESSION_FIELDS, ...ROW_FIELDS].filter(f => f === 'exercise' || table.some(row => !blank(row[f])))
  const heading: SheetRow = fields.map(f => ({ text: HEADINGS[f] }))
  return {
    name: 'Program',
    rows: [heading, ...table.map(row => fields.map(f => toCell(row[f])))],
    rowNames: ['', ...table.map(row => [weekName(row.week), row.day, row.exercise].filter(v => !blank(v)).join(' '))],
  }
}

/** A spreadsheet as text for the AI: tab-separated cells, one line per row, with row numbers */
export function sheetsToText(sheets: Sheet[]): string {
  const cell = (c: SheetCell | null) =>
    !c ? '' : c.date ? `${c.date.y}-${String(c.date.m).padStart(2, '0')}-${String(c.date.d).padStart(2, '0')}` : c.text
  return sheets.map(s => [
    `Tab: ${s.name}`,
    ...s.rows.flatMap((row, r) => (row.some(Boolean) ? [`${r + 1}\t${row.map(cell).join('\t').trimEnd()}`] : [])),
  ].join('\n')).join('\n\n')
}
