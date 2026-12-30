/**
 * Sheet import, step 2: work out what each column means.
 *
 * Headers are matched against the words coaches use. Anything not recognised is left as
 * "Don't import" for the coach to set; nothing is guessed from the values.
 */
import type { Sheet, SheetCell, SheetRow } from './readSheets'

export type SheetField =
  | 'block' | 'week' | 'day' | 'session' | 'part' | 'order'
  | 'exercise' | 'sets' | 'reps' | 'sets_reps' | 'load' | 'rpe'
  | 'distance' | 'duration' | 'target_time' | 'rest' | 'tempo'
  | 'category' | 'notes' | 'filter' | 'skip'

export const FIELD_GROUPS: { label: string; fields: { value: SheetField; label: string }[] }[] = [
  { label: 'Where it goes', fields: [
    { value: 'block', label: 'Block / phase' },
    { value: 'week', label: 'Week' },
    { value: 'day', label: 'Day or date' },
    { value: 'session', label: 'Session name' },
    { value: 'part', label: 'Section (warm-up, main…)' },
    { value: 'order', label: 'Order (A1, A2…)' },
  ] },
  { label: 'What to do', fields: [
    { value: 'exercise', label: 'Exercise' },
    { value: 'sets', label: 'Sets' },
    { value: 'reps', label: 'Reps' },
    { value: 'sets_reps', label: 'Sets × reps together' },
    { value: 'load', label: 'Load' },
    { value: 'rpe', label: 'RPE' },
    { value: 'distance', label: 'Distance' },
    { value: 'duration', label: 'Work time' },
    { value: 'target_time', label: 'Target time' },
    { value: 'rest', label: 'Rest' },
    { value: 'tempo', label: 'Tempo' },
    { value: 'category', label: 'Exercise type' },
    { value: 'notes', label: 'Notes' },
  ] },
  { label: 'Other', fields: [
    { value: 'filter', label: 'Choose which rows' },
    { value: 'skip', label: "Don't import" },
  ] },
]

export const fieldLabel = (f: SheetField) =>
  FIELD_GROUPS.flatMap(g => g.fields).find(x => x.value === f)!.label

/** Units a bare number in this column could be in. The coach picks when the header doesn't say. */
export const FIELD_UNITS: Partial<Record<SheetField, { value: string; label: string }[]>> = {
  load: [
    { value: '%', label: '% of max' },
    { value: 'kg', label: 'kg' },
    { value: 'lb', label: 'lb' },
    { value: 'rpe', label: 'RPE' },
  ],
  distance: [
    { value: 'm', label: 'metres' },
    { value: 'km', label: 'km' },
    { value: 'yd', label: 'yards' },
    { value: 'mi', label: 'miles' },
  ],
  duration: [{ value: 's', label: 'seconds' }, { value: 'min', label: 'minutes' }],
  target_time: [{ value: 's', label: 'seconds' }, { value: 'min', label: 'minutes' }],
  rest: [{ value: 's', label: 'seconds' }, { value: 'min', label: 'minutes' }],
}

export interface SheetColumn {
  index: number
  header: string
  field: SheetField
  unit?: string
  samples: string[]
}

export interface SheetMatch {
  headerRow: number
  columns: SheetColumn[]
}

const ALIASES: Record<Exclude<SheetField, 'skip'>, string[]> = {
  block: ['block', 'phase', 'mesocycle', 'meso', 'cycle', 'training block'],
  week: ['week', 'weeks', 'wk', 'week no', 'week number', 'week #', 'microcycle'],
  day: ['day', 'days', 'date', 'weekday', 'day of week', 'training day'],
  session: ['session', 'session name', 'workout', 'workout name', 'session title'],
  part: ['part', 'section', 'segment', 'component', 'portion'],
  order: ['order', '#', 'no', 'number', 'sequence', 'superset', 'exercise order', 'exercise #'],
  exercise: ['exercise', 'exercises', 'exercise name', 'movement', 'drill', 'activity', 'lift'],
  sets: ['sets', 'set', 'series', 'rounds'],
  reps: ['reps', 'rep', 'repetitions', 'reps per set'],
  sets_reps: ['sets x reps', 'set x rep', 'sets/reps', 'sets / reps', 'sets & reps', 'sets and reps', 'sxr', 'scheme', 'prescription'],
  load: ['load', 'weight', 'intensity', 'resistance', '1rm', 'rm', 'of 1rm', 'percent', 'percentage', 'target load', 'target weight'],
  rpe: ['rpe', 'target rpe'],
  distance: ['distance', 'dist', 'distance per rep'],
  duration: ['time', 'duration', 'work', 'work time', 'time on'],
  target_time: ['target time', 'target', 'goal time', 'goal', 'target split'],
  rest: ['rest', 'recovery', 'rest time', 'rest period', 'rest between sets', 'rest interval', 'time off'],
  tempo: ['tempo'],
  category: ['category', 'type', 'exercise type'],
  notes: ['note', 'notes', 'comment', 'comments', 'cue', 'cues', 'coaching cues', 'coaching notes', 'coach notes', 'instructions', 'description', 'details'],
  filter: ['track', 'version', 'variant', 'option', 'stream'],
}

const UNIT_WORDS: Record<string, string> = {
  '%': '%', percent: '%', kg: 'kg', kgs: 'kg', lb: 'lb', lbs: 'lb', pounds: 'lb', rpe: 'rpe',
  m: 'm', meters: 'm', metres: 'm', km: 'km', yd: 'yd', yds: 'yd', yards: 'yd', mi: 'mi', miles: 'mi',
  s: 's', sec: 's', secs: 's', seconds: 's', min: 'min', mins: 'min', minutes: 'min',
}
/** A header that is only a unit still says what the column is */
const UNIT_ONLY: Record<string, SheetField> = {
  '%': 'load', kg: 'load', lb: 'load', rpe: 'rpe', m: 'distance', km: 'distance', yd: 'distance', mi: 'distance', s: 'duration', min: 'duration',
}

export const normHeader = (h: string) => h.toLowerCase().replace(/[×✕]/g, 'x').replace(/\s+/g, ' ').replace(/[:.*]+$/, '').trim()

/** Headers coaches name their notes column; other headers are kept in front of the note */
export const isNotesHeader = (h: string) => ALIASES.notes.includes(normHeader(h))

export function matchHeader(header: string): { field: SheetField; unit?: string } {
  const h = normHeader(header)
  const find = (s: string) =>
    (Object.keys(ALIASES) as (keyof typeof ALIASES)[]).find(f => ALIASES[f].includes(s))

  // "Rest (sec)", "% 1RM", "Weight kg" → name and unit
  const inBrackets = h.match(/[([]\s*([^)\]]+?)\s*[)\]]/)?.[1]
  const words = h.replace(/[([][^)\]]*[)\]]/g, ' ').replace(/%/g, ' % ').split(/\s+/).filter(Boolean)
  let unit = inBrackets ? UNIT_WORDS[inBrackets] ?? (inBrackets.includes('%') ? '%' : undefined) : undefined
  let name = words.join(' ')
  let field = find(h) ?? find(name)
  if (!field) {
    const unitWord = words.find(w => UNIT_WORDS[w])
    if (unitWord) {
      unit ??= UNIT_WORDS[unitWord]
      name = words.filter(w => w !== unitWord).join(' ')
      field = name ? find(name) : (UNIT_ONLY[unit!] as typeof field)
    }
  }
  if (!field) return { field: 'skip' }
  if (unit && !FIELD_UNITS[field] && field !== 'rpe') return { field: 'skip' } // "Tempo (m)" is a distance total, not a tempo
  const allowed = FIELD_UNITS[field]?.some(u => u.value === unit)
  return allowed ? { field, unit } : { field }
}

const SINGLE_USE = (f: SheetField) => f !== 'notes' && f !== 'skip'

/** The row that names the columns: the one with the most headers we know, in the first 30 rows */
export function findHeaderRow(rows: SheetRow[]): number {
  let best = -1
  let bestScore = 1
  rows.slice(0, 30).forEach((row, r) => {
    const fields = new Set(row.flatMap(c => (c ? [matchHeader(c.text).field] : [])).filter(f => f !== 'skip'))
    if (fields.size > bestScore) {
      best = r
      bestScore = fields.size
    }
  })
  if (best >= 0) return best
  return rows.slice(0, 30).findIndex(row => row.filter(c => c && c.number === undefined && !c.date).length >= 3)
}

export function matchSheet(sheet: Sheet, headerRow = findHeaderRow(sheet.rows)): SheetMatch | null {
  const header = sheet.rows[headerRow]
  if (!header) return null
  const used = new Set<SheetField>()
  const columns: SheetColumn[] = []
  header.forEach((cell, index) => {
    const values = sheet.rows.slice(headerRow + 1).flatMap(row => (row[index] ? [row[index]!.text] : []))
      .filter(t => !cell || normHeader(t) !== normHeader(cell.text))
    if (!cell && !values.length) return
    let { field, unit } = cell ? matchHeader(cell.text) : { field: 'skip' as SheetField, unit: undefined }
    // A second "Reps" column can't also be reps: leave it for the coach to decide
    if (SINGLE_USE(field) && used.has(field)) { field = 'skip'; unit = undefined }
    used.add(field)
    columns.push({
      index,
      header: cell?.text ?? `Column ${columnLetter(index)}`,
      field,
      unit,
      samples: [...new Set(values)].slice(0, 3),
    })
  })
  return { headerRow, columns }
}

export function columnLetter(i: number): string {
  return (i >= 26 ? columnLetter(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26))
}

/** Same headers in the same places = same layout: used to import several tabs at once and to remember a match */
export const layoutKey = (m: SheetMatch) => m.columns.map(c => `${c.index}:${normHeader(c.header)}`).join('|')

/** Fields used by more than one column. Only notes may repeat. */
export function duplicateFields(columns: SheetColumn[]): SheetField[] {
  const seen = new Set<SheetField>()
  const twice = new Set<SheetField>()
  for (const { field } of columns) {
    if (!SINGLE_USE(field)) continue
    if (seen.has(field)) twice.add(field)
    seen.add(field)
  }
  return [...twice]
}

/** True when headers like Sets and Reps repeat: usually weeks laid out side by side */
export function looksSideBySide(m: SheetMatch): boolean {
  const count = new Map<string, number>()
  for (const c of m.columns) {
    const { field } = matchHeader(c.header)
    if (['sets', 'reps', 'sets_reps', 'load'].includes(field)) count.set(field, (count.get(field) ?? 0) + 1)
  }
  return [...count.values()].some(n => n > 1)
}

export const isRepeatedHeader = (row: SheetRow, header: SheetRow) => {
  const filled = row.flatMap((c, i): [SheetCell, SheetCell | null][] => (c ? [[c, header[i] ?? null]] : []))
  return filled.length > 1 && filled.every(([c, h]) => h && normHeader(c.text) === normHeader(h.text))
}

// ─── Remembering a coach's match (on this device) ───────────────────

type Saved = Record<string, { field: SheetField; unit?: string }[]>
const storageKey = (coachId: string) => `coachhub:sheet-matches:${coachId}`

function loadAll(coachId: string): Saved {
  try {
    return JSON.parse(localStorage.getItem(storageKey(coachId)) ?? '{}')
  } catch {
    return {}
  }
}

/** Applies the coach's last match for this layout. Returns true if there was one. */
export function applySavedMatch(coachId: string, m: SheetMatch): boolean {
  const saved = loadAll(coachId)[layoutKey(m)]
  if (saved?.length !== m.columns.length) return false
  m.columns.forEach((c, i) => Object.assign(c, { field: saved[i]!.field, unit: saved[i]!.unit }))
  return true
}

export function saveMatch(coachId: string, m: SheetMatch) {
  try {
    const { [layoutKey(m)]: _old, ...rest } = loadAll(coachId)
    const entries = [...Object.entries(rest).slice(-19), [layoutKey(m), m.columns.map(({ field, unit }) => ({ field, unit }))]]
    localStorage.setItem(storageKey(coachId), JSON.stringify(Object.fromEntries(entries)))
  } catch {
    // Storage full or blocked: the coach matches again next time
  }
}
