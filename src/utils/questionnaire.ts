/** What a questionnaire is made of, and the rules both sides share. No database or screen code, so it can be tested on its own. */
import { addDays, parseIsoDate } from '../../supabase/functions/_shared/planDelivery'

export const QUESTION_TYPES = {
  scale: 'Rating scale', yes_no: 'Yes or no', one: 'Pick one', many: 'Pick several', number: 'Number', date: 'Date', text: 'Text',
} as const
export type QuestionType = keyof typeof QUESTION_TYPES

export interface Question {
  id: string
  type: QuestionType
  text: string
  /** one, many */
  options?: string[]
  /** scale: 1 to max, with words for each end */
  max?: 5 | 10
  low?: string
  high?: string
  /** number */
  unit?: string
  /** Only ask after this answer to an earlier question */
  show_if?: { id: string; is: string }
}
export type Answer = string | number | string[]
export type Answers = Record<string, Answer>

export const newQuestion = (type: QuestionType = 'scale'): Question => {
  const q: Question = { id: crypto.randomUUID().slice(0, 8), type, text: '' }
  if (type === 'one' || type === 'many') q.options = ['', '']
  if (type === 'scale') Object.assign(q, { max: 10, low: '', high: '' })
  return q
}

/** The answers another question can depend on; none for the open types */
export const choices = (q: Question): string[] =>
  q.type === 'yes_no' ? ['Yes', 'No'] : q.type === 'one' || q.type === 'many' ? (q.options ?? []).filter(o => o.trim()) : []

/** The questions to ask given the answers so far. A follow-up hides with the question it follows. */
export function visible(questions: Question[], answers: Answers): Question[] {
  const shown = new Set<string>()
  return questions.filter(q => {
    if (q.show_if) {
      const a = answers[q.show_if.id]
      if (!shown.has(q.show_if.id) || !(Array.isArray(a) ? a.includes(q.show_if.is) : a === q.show_if.is)) return false
    }
    shown.add(q.id)
    return true
  })
}

const isBlank = (a: Answer | null | undefined) => a == null || (typeof a === 'string' ? !a.trim() : Array.isArray(a) && !a.length)

/** What to save: no blanks, and nothing typed into a question that was hidden again */
export function answersToSave(questions: Question[], answers: Answers): Answers {
  return Object.fromEntries(visible(questions, answers).filter(q => !isBlank(answers[q.id]))
    .map(q => { const a = answers[q.id]!; return [q.id, typeof a === 'string' ? a.trim() : a] }))
}

/** The form as it should be stored: trimmed, without fields left over from another question type */
export function cleanQuestions(questions: Question[]): Question[] {
  return questions.map(q => ({
    id: q.id, type: q.type, text: q.text.trim(),
    ...((q.type === 'one' || q.type === 'many') && { options: (q.options ?? []).map(o => o.trim()).filter(Boolean) }),
    ...(q.type === 'scale' && { max: q.max ?? 10, low: q.low?.trim() ?? '', high: q.high?.trim() ?? '' }),
    ...(q.type === 'number' && q.unit?.trim() && { unit: q.unit.trim() }),
    ...(q.show_if && { show_if: { ...q.show_if, is: q.show_if.is.trim() } }),
  }))
}

/** The first thing to fix before a form can be saved, in words for the coach; empty when it is fine */
export function formProblem(title: string, reason: string, questions: Question[]): string {
  if (!title.trim()) return 'Give it a title.'
  if (!reason.trim()) return 'Say why you ask. Athletes see this before the first question.'
  if (!questions.length) return 'Add a question.'
  if (questions.length > 50) return 'Keep it to 50 questions.'
  for (const [i, q] of cleanQuestions(questions).entries()) {
    const n = `Question ${i + 1}`
    if (!q.text) return `${n} has no text.`
    if (q.options && q.options.length < 2) return `${n} needs at least two choices.`
    if (q.options && new Set(q.options).size < q.options.length) return `${n} has the same choice twice.`
    if (q.show_if) {
      const before = questions.slice(0, i).find(p => p.id === q.show_if!.id)
      if (!before) return `${n} follows a question that is gone or now comes after it.`
      if (!choices(before).map(c => c.trim()).includes(q.show_if.is)) return `${n} waits for an answer that is no longer a choice.`
    }
  }
  return ''
}

export function showAnswer(q: Question, a: Answer | undefined): string {
  if (isBlank(a)) return 'Skipped'
  if (q.type === 'scale') return `${a} of ${q.max ?? 10}`
  if (q.type === 'number') return q.unit ? `${a} ${q.unit}` : String(a)
  if (q.type === 'date') return parseIsoDate(a as string).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
  return Array.isArray(a) ? a.join(', ') : String(a)
}

export const REPEATS = [
  { every: null, label: 'Once' }, { every: 1, label: 'Every day' }, { every: 7, label: 'Every week' }, { every: 28, label: 'Every 4 weeks' },
] as const
export const repeatLabel = (every: number | null) => REPEATS.find(r => r.every === every)?.label ?? 'Once'

/** The day the current round began if it still needs an answer, otherwise null. Missed rounds don't pile up. */
export function dueSince(send: { start_date: string; every_days: number | null }, lastAnswer: string | null, today: string): string | null {
  if (today < send.start_date) return null
  if (!send.every_days) return lastAnswer ? null : send.start_date
  const days = Math.round((parseIsoDate(today).getTime() - parseIsoDate(send.start_date).getTime()) / 86_400_000)
  const round = addDays(send.start_date, days - (days % send.every_days))
  return lastAnswer && lastAnswer >= round ? null : round
}

export interface AnswerSet { id: string; form_id: string; title: string; asked_by: string; answered_on: string; questions: Question[]; answers: Answers }

/** One entry per form, newest first, each with its own history newest first */
export function byForm<T extends AnswerSet>(sets: T[]): T[][] {
  const groups = new Map<string, T[]>()
  for (const s of [...sets].sort((a, b) => b.answered_on.localeCompare(a.answered_on))) {
    groups.set(s.form_id, [...(groups.get(s.form_id) ?? []), s])
  }
  return [...groups.values()]
}

/** Ratings and numbers answered more than once, oldest first, for a chart. A question the coach rewrote starts a new line. */
export function trends(history: AnswerSet[]) {
  const lines = new Map<string, { question: Question; points: { day: string; value: number }[] }>()
  for (const s of [...history].sort((a, b) => a.answered_on.localeCompare(b.answered_on))) {
    for (const q of s.questions) {
      const value = s.answers[q.id]
      if ((q.type !== 'scale' && q.type !== 'number') || typeof value !== 'number') continue
      const key = [q.id, q.type, q.text, q.max, q.unit].join('|')
      if (!lines.has(key)) lines.set(key, { question: q, points: [] })
      lines.get(key)!.points.push({ day: s.answered_on, value })
    }
  }
  return [...lines.values()].filter(l => l.points.length > 1)
}
