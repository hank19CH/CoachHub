/** A coach's private notebook. Only its writer can open it; see 20270119_coach_notebook.sql. */
import { supabase } from '@/lib/supabase'

export interface NotebookNote { id: string; title: string; body: string; updated_at: string }

const db = supabase as any
async function run<T>(query: PromiseLike<{ data: any; error: any }>): Promise<T> {
  const { data, error } = await query
  if (error) throw error
  return data
}
const NOTE = 'id, title, body, updated_at'

export const fetchNotebook = () => run<NotebookNote[]>(db.from('coach_notebook').select(NOTE).order('updated_at', { ascending: false }))
export const fetchNotebookNote = (id: string) => run<NotebookNote | null>(db.from('coach_notebook').select(NOTE).eq('id', id).maybeSingle())

/** `opened` is the note as it was when editing began. False: it was changed or deleted elsewhere since, and nothing was saved. */
export async function saveNotebookNote(note: { title: string; body: string }, opened?: NotebookNote): Promise<boolean> {
  const fields = { title: note.title.trim(), body: note.body }
  if (!opened) {
    await run(db.from('coach_notebook').insert(fields))
    return true
  }
  const saved = await run<unknown[]>(db.from('coach_notebook').update(fields).eq('id', opened.id).eq('updated_at', opened.updated_at).select('id'))
  return saved.length > 0
}
export async function deleteNotebookNote(id: string): Promise<void> {
  await run(db.from('coach_notebook').delete().eq('id', id))
}
