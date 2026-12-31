/** Training notes, written by an athlete or their coach. The database enforces who sees what; see 20270118_training_notes.sql. */
import { supabase } from '@/lib/supabase'
import { fetchNotices } from '@/services/sharing'

export interface TrainingNote {
  id: string
  author_id: string | null
  body: string
  created_at: string
  /** Empty when the writer closed their account, or their profile is private to the reader */
  author: { display_name: string } | null
}
/** A share without a notice belongs to the coach who wrote the note */
export interface MyNote extends TrainingNote { shares: { coach_id: string; notice: string | null; stopped_at: string | null }[] }

const db = supabase as any
async function run<T>(query: PromiseLike<{ data: any; error: any }>): Promise<T> {
  const { data, error } = await query
  if (error) throw error
  return data
}
const NOTE = 'id, author_id, body, created_at, author:profiles!training_notes_author_id_fkey(display_name)'
export const NOTE_MAX = 5000

export async function deleteNote(id: string): Promise<void> {
  const gone = await run<unknown[]>(db.from('training_notes').delete().eq('id', id).select('id'))
  if (!gone.length) throw new Error('The note was not deleted')
}

// Athlete
export const fetchMyNotes = (me: string) =>
  run<MyNote[]>(db.from('training_notes').select(`${NOTE}, shares:note_shares(coach_id, notice, stopped_at)`)
    .eq('athlete_id', me).order('created_at', { ascending: false }))
export async function fetchNoteNotices(): Promise<{ keep: string; share: string }> {
  const n = await fetchNotices()
  return { keep: n.keep_note, share: n.share_note }
}
export const saveMyNote = (me: string, body: string, notice: string) =>
  run<string>(db.rpc('write_note', { p_athlete: me, p_body: body, p_notice: notice }))
export const shareNote = (id: string, coachId: string, share: boolean, notice: string) =>
  run<null>(db.rpc('share_note', { p_note: id, p_coach: coachId, p_share: share, p_notice: notice }))

// Coach
export const fetchNotesAbout = (athleteId: string) =>
  run<TrainingNote[]>(db.from('training_notes').select(NOTE).eq('athlete_id', athleteId).order('created_at', { ascending: false }))
export const writeNote = (athleteId: string, body: string) => run<string>(db.rpc('write_note', { p_athlete: athleteId, p_body: body }))
/** The coach who wrote a note can take it back for a day */
export const canTakeBack = (note: TrainingNote, me: string) =>
  note.author_id === me && Date.now() - new Date(note.created_at).getTime() < 24 * 60 * 60 * 1000
