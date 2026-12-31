/** My documents: what an athlete keeps and shares one at a time. The database enforces who sees what; see 20270115_athlete_documents.sql. */
import { supabase } from '@/lib/supabase'
import { fetchNotices } from '@/services/sharing'
import { parseIsoDate } from '@/utils/dates'

export interface AthleteDocument {
  id: string
  title: string
  dated: string
  body: string | null
  file_path: string | null
  file_type: string | null
}
export interface MyDocument extends AthleteDocument { shares: { coach_id: string; stopped_at: string | null }[] }
export interface DocumentRequest {
  id: string
  what: string
  reason: string
  created_at: string
  closed_at: string | null
  welcome_id: string | null
  closed_as: 'shared' | 'declined' | 'withdrawn' | 'link' | null
}
export interface RequestToMe extends DocumentRequest { coach: { id: string; display_name: string } }

const BUCKET = 'athlete-documents'
export const FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
export const MAX_BYTES = 10 * 1024 * 1024

const db = supabase as any
async function run<T>(query: PromiseLike<{ data: any; error: any }>): Promise<T> {
  const { data, error } = await query
  if (error) throw error
  return data
}
const DOCUMENT = 'id, title, dated, body, file_path, file_type'
export const documentDay = (d: string) => parseIsoDate(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

/**
 * Opened through the signed-in person each time, never by a link that keeps working after sharing stops.
 * Supabase's cache answers a repeated address for the same login without asking the database again (seen on live,
 * 31 Dec 2026), so each opening uses a new address.
 */
export async function openFile(doc: AthleteDocument): Promise<Blob> {
  const { data, error } = await supabase.storage.from(BUCKET).download(`${doc.file_path}?once=${crypto.randomUUID()}`)
  if (error) throw error
  return new Blob([data], { type: doc.file_type! }) // the type the database checked, not one the file claims
}

/** Photos carry where they were taken. Redrawing leaves that out and makes them smaller. */
export async function withoutPhotoDetails(file: File): Promise<Blob> {
  if (file.type === 'application/pdf') return file
  const image = await createImageBitmap(file)
  const scale = Math.min(1, 3000 / Math.max(image.width, image.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(image.width * scale)
  canvas.height = Math.round(image.height * scale)
  const paint = canvas.getContext('2d')!
  paint.fillStyle = '#fff' // JPEG has no see-through parts
  paint.fillRect(0, 0, canvas.width, canvas.height)
  paint.drawImage(image, 0, 0, canvas.width, canvas.height)
  return new Promise((done, fail) => canvas.toBlob(b => (b ? done(b) : fail(new Error('The photo could not be read'))), 'image/jpeg', 0.9))
}

// Athlete
export const fetchMyDocuments = (me: string) =>
  run<MyDocument[]>(db.from('athlete_documents').select(`${DOCUMENT}, shares:document_shares(coach_id, stopped_at)`)
    .eq('athlete_id', me).order('dated', { ascending: false }).order('created_at', { ascending: false }))
export const fetchRequestsToMe = (me: string) =>
  run<RequestToMe[]>(db.from('document_requests').select('*, coach:profiles!document_requests_coach_id_fkey(id, display_name)')
    .eq('athlete_id', me).is('closed_at', null).order('created_at'))
export async function fetchDocumentNotices(): Promise<{ keep: string; share: string }> {
  const n = await fetchNotices()
  return { keep: n.keep_documents, share: n.share_document }
}

/** Saves, and with `answers` also shares with the coach who asked. */
export async function saveDocument(me: string, doc: { title: string; dated: string; body: string; file: Blob | null },
  keepNotice: string, answers?: { request: string; notice: string }): Promise<void> {
  const id = crypto.randomUUID()
  const path = `${me}/${id}`
  if (doc.file) {
    const { error } = await supabase.storage.from(BUCKET).upload(path, doc.file, { contentType: doc.file.type, cacheControl: '0' })
    if (error) throw error
  }
  const { error } = await db.rpc('save_document', {
    p_id: id, p_title: doc.title, p_dated: doc.dated, p_body: doc.body, p_file_type: doc.file?.type ?? null, p_notice: keepNotice,
    p_request: answers?.request ?? null, p_share_notice: answers?.notice ?? null,
  })
  if (error) {
    if (doc.file) await supabase.storage.from(BUCKET).remove([path])
    throw error
  }
}
export const shareDocument = (id: string, coachId: string, share: boolean, notice: string, requestId?: string) =>
  run<null>(db.rpc('share_document', { p_document: id, p_coach: coachId, p_share: share, p_notice: notice, p_request: requestId ?? null }))
/** The file goes first; the database refuses to drop a document whose file is still stored. */
export async function deleteDocument(doc: AthleteDocument): Promise<void> {
  if (doc.file_path) {
    const { error } = await supabase.storage.from(BUCKET).remove([doc.file_path])
    if (error) throw error
  }
  const gone = await run<unknown[]>(db.from('athlete_documents').delete().eq('id', doc.id).select('id'))
  if (!gone.length) throw new Error('The document was not deleted')
}

// Coach
export const fetchSharedDocuments = (athleteId: string) =>
  run<AthleteDocument[]>(db.from('athlete_documents').select(DOCUMENT).eq('athlete_id', athleteId).order('dated', { ascending: false }))
/** What this coach asked for, newest first. One open request at a time, plus those from the welcome package. */
export const fetchMyRequests = (athleteId: string, me: string) =>
  run<DocumentRequest[]>(db.from('document_requests').select('*').eq('athlete_id', athleteId).eq('coach_id', me)
    .order('created_at', { ascending: false }).limit(50))
export const requestDocument = (athleteId: string, what: string, reason: string) =>
  run<null>(db.rpc('request_document', { p_athlete: athleteId, p_what: what, p_reason: reason }))

/** Athletes say no thanks; coaches take a request back */
export const closeRequest = (id: string) => run<null>(db.rpc('close_document_request', { p_request: id }))
