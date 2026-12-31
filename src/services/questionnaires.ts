/** Questionnaires a coach builds and sends, and the answers an athlete keeps or shares. The database enforces who sees what;
 * see 20270113_questionnaires.sql. */
import { supabase } from '@/lib/supabase'
import { fetchNotices } from '@/services/sharing'
import { cleanQuestions, type Answers, type AnswerSet, type Question } from '@/utils/questionnaire'

export interface Questionnaire { id: string; title: string; reason: string; questions: Question[]; updated_at: string }
export interface Send {
  id: string
  questionnaire_id: string
  athlete_id: string
  start_date: string
  every_days: number | null
  created_at: string
  ended_at: string | null
  ended_by: 'athlete' | 'coach' | 'link' | null
}
export interface SentToMe extends Send {
  form: Questionnaire
  coach: { id: string; display_name: string }
  lastAnswer: string | null
}
export interface MyAnswers extends AnswerSet { shares: { coach_id: string; stopped_at: string | null }[] }

const db = supabase as any
async function run<T>(query: PromiseLike<{ data: any; error: any }>): Promise<T> {
  const { data, error } = await query
  if (error) throw error
  return data
}
const FORM = 'id, title, reason, questions, updated_at'
const ANSWERS = 'id, form_id, title, asked_by, answered_on, questions, answers'

// Coach
export const fetchForms = (coachId: string) =>
  run<Questionnaire[]>(db.from('questionnaires').select(FORM).eq('coach_id', coachId).order('updated_at', { ascending: false }))
export const fetchForm = (id: string) => run<Questionnaire | null>(db.from('questionnaires').select(FORM).eq('id', id).maybeSingle())

export function saveForm(coachId: string, form: { id?: string; title: string; reason: string; questions: Question[] }) {
  const values = { title: form.title.trim(), reason: form.reason.trim(), questions: cleanQuestions(form.questions) }
  return run<Questionnaire>(form.id
    ? db.from('questionnaires').update(values).eq('id', form.id).select(FORM).single()
    : db.from('questionnaires').insert({ ...values, coach_id: coachId }).select(FORM).single())
}
export async function deleteForm(id: string): Promise<void> {
  const gone = await run<unknown[]>(db.from('questionnaires').delete().eq('id', id).select('id'))
  if (!gone.length) throw new Error('The questionnaire was not deleted')
}
/** How many athletes got it. Those who already have it, or have paused this coach's requests, are left out. */
export const sendForm = (id: string, athleteIds: string[], start: string, every: number | null) =>
  run<number>(db.rpc('send_questionnaire', { p_questionnaire: id, p_athletes: athleteIds, p_start: start, p_every: every }))
export const fetchSends = (formId: string) =>
  run<(Send & { athlete: { display_name: string } })[]>(db.from('questionnaire_sends')
    .select('*, athlete:profiles!questionnaire_sends_athlete_id_fkey(display_name)').eq('questionnaire_id', formId).order('created_at', { ascending: false }))
/** The newest day each athlete shared answers to this form with the coach */
export async function fetchLastShared(formId: string): Promise<Map<string, string>> {
  const rows = await run<{ athlete_id: string; answered_on: string }[]>(
    db.from('questionnaire_answers').select('athlete_id, answered_on').eq('form_id', formId).order('answered_on'))
  return new Map(rows.map(r => [r.athlete_id, r.answered_on]))
}
export const fetchSharedAnswers = (athleteId: string) =>
  run<AnswerSet[]>(db.from('questionnaire_answers').select(ANSWERS).eq('athlete_id', athleteId).order('answered_on', { ascending: false }))

// Athlete
export async function fetchSentToMe(me: string, sendId?: string): Promise<SentToMe[]> {
  let sends = db.from('questionnaire_sends')
    .select(`*, form:questionnaires(${FORM}), coach:profiles!questionnaire_sends_coach_id_fkey(id, display_name)`)
    .eq('athlete_id', me).is('ended_at', null).order('start_date')
  if (sendId) sends = sends.eq('id', sendId)
  const rows = await run<SentToMe[]>(sends)
  if (!rows.length) return []
  const answered = await run<{ send_id: string; answered_on: string }[]>(
    db.from('questionnaire_answers').select('send_id, answered_on').in('send_id', rows.map(r => r.id)).order('answered_on'))
  const last = new Map(answered.map(a => [a.send_id, a.answered_on]))
  return rows.map(r => ({ ...r, lastAnswer: last.get(r.id) ?? null }))
}
export const fetchMyAnswers = (me: string) =>
  run<MyAnswers[]>(db.from('questionnaire_answers').select(`${ANSWERS}, shares:questionnaire_shares(coach_id, stopped_at)`)
    .eq('athlete_id', me).order('answered_on', { ascending: false }))

export async function fetchAnswerNotices(): Promise<{ keep: string; share: string }> {
  const n = await fetchNotices()
  return { keep: n.keep_answers, share: n.share_answers }
}
/** Saves, and shares with the coach who asked when shareNotice is given */
export const saveAnswers = (send: SentToMe, day: string, answers: Answers, keepNotice: string, shareNotice: string | null) =>
  run<string>(db.rpc('save_answers', {
    p_send: send.id, p_seen: send.form.updated_at, p_day: day, p_answers: answers, p_notice: keepNotice, p_share_notice: shareNotice,
  }))
export const shareAnswers = (answerId: string, coachId: string, share: boolean, notice: string) =>
  run<null>(db.rpc('share_answers', { p_answer: answerId, p_coach: coachId, p_share: share, p_notice: notice }))
export async function deleteAnswers(id: string): Promise<void> {
  const gone = await run<unknown[]>(db.from('questionnaire_answers').delete().eq('id', id).select('id'))
  if (!gone.length) throw new Error('The answers were not deleted')
}

/** Athletes say no thanks or stop a repeat; coaches stop asking */
export const endSend = (id: string) => run<null>(db.rpc('end_questionnaire', { p_send: id }))
