/** Joining a coach: the package a coach writes once, and the checklist each athlete gets from it.
 * The database sends it when someone joins and enforces who sees what; see 20270121_joining_a_coach.sql. */
import type { LocationQuery } from 'vue-router'
import { supabase } from '@/lib/supabase'
import { normalizeVideoUrl } from '@/utils/video'

export interface PackageLink { title: string; url: string }
export interface PackageDocument { what: string; reason: string }
export interface WelcomePackage {
  auto_send: boolean
  message: string
  links: PackageLink[]
  equipment: string[]
  questionnaire_ids: string[]
  documents: PackageDocument[]
}
/** done: answered or shared. declined: the athlete said no, which also settles it. */
export type AskState = 'open' | 'done' | 'declined'
export interface Welcome {
  id: string
  coach: { id: string; display_name: string; avatar_url: string | null }
  message: string
  links: PackageLink[]
  equipment: string[]
  got: string[]
  read: boolean
  sharing: boolean
  questionnaires: { id: string; title: string; state: AskState }[]
  documents: { id: string; title: string; reason: string; state: AskState }[]
}

const db = supabase as any
async function run<T>(query: PromiseLike<{ data: any; error: any }>): Promise<T> {
  const { data, error } = await query
  if (error) throw error
  return data
}

// Coach
export const fetchPackage = (coachId: string) =>
  run<WelcomePackage | null>(db.from('coach_packages').select('auto_send, message, links, equipment, questionnaire_ids, documents').eq('coach_id', coachId).maybeSingle())
export const savePackage = (coachId: string, p: WelcomePackage) =>
  run<null>(db.from('coach_packages').upsert({ ...p, coach_id: coachId, updated_at: new Date().toISOString() }))
export const sendWelcome = (athleteId: string) => run<null>(db.rpc('send_welcome', { p_athlete: athleteId }))
export const welcomeSentAt = (athleteId: string) => run<string | null>(db.rpc('welcome_sent', { p_athlete: athleteId }))

/** Drops empty rows and duplicates; says what is wrong with half-filled ones. */
export function tidyPackage(p: WelcomePackage): { value: WelcomePackage; problem: string } {
  const links = p.links.map(l => ({ title: l.title.trim(), url: l.url.trim() })).filter(l => l.title || l.url)
  const documents = p.documents.map(d => ({ what: d.what.trim(), reason: d.reason.trim() })).filter(d => d.what || d.reason)
  const equipment = [...new Set(p.equipment.map(e => e.trim()).filter(Boolean))]
  const problem = !p.message.trim() ? 'Write a welcome message.'
    : links.some(l => !l.title || !normalizeVideoUrl(l.url)) ? 'Give each link a name and a web address.'
    : documents.some(d => !d.what || !d.reason) ? 'Say what each document is and why you need it.'
    : new Set(documents.map(d => d.what)).size < documents.length ? 'You ask for the same document twice.'
    : equipment.length > 40 ? 'List up to 40 pieces of equipment.'
    : equipment.some(e => e.length > 200) ? 'Keep each piece of equipment under 200 characters.' : ''
  return {
    value: { ...p, message: p.message.trim(), links: links.map(l => ({ ...l, url: normalizeVideoUrl(l.url) ?? l.url })), equipment, documents },
    problem,
  }
}

// Athlete
export const fetchWelcomes = () => run<Welcome[]>(db.rpc('my_welcomes'))
export const updateWelcome = (id: string, change: { got?: string[]; read_at?: string; sharing_at?: string; closed_at?: string }) =>
  run<null>(db.from('coach_welcomes').update(change).eq('id', id))

/** One step per part the coach filled in, plus the choice of what to share */
export function progress(w: Welcome): { done: number; total: number } {
  const steps = [
    w.read,
    ...(w.equipment.length ? [w.equipment.every(e => w.got.includes(e))] : []),
    ...[...w.questionnaires, ...w.documents].map(a => a.state !== 'open'),
    w.sharing,
  ]
  return { done: steps.filter(Boolean).length, total: steps.length }
}

/** Pages opened from a checklist (?welcome=id) lead back to it */
export const backFrom = (query: LocationQuery, otherwise: string) =>
  typeof query.welcome === 'string' && /^[\da-f-]{36}$/i.test(query.welcome) ? `/welcome/${query.welcome}` : otherwise
