// Supabase Edge Function: smart-import
//
// Reads a training program (PDF, photos, or a spreadsheet the column matcher can't handle) with
// Claude Sonnet. A long program takes minutes, more than the 150 s a request may last, so this
// answers at once and reads in the background. The app watches the ai_imports row for the result.
//
// Body: { fileName, paths: string[] }  files the coach uploaded to the program-imports bucket
//   or: { fileName, sheetText: string }
// Answer: 202 { id, used, limit }

import { createClient } from 'jsr:@supabase/supabase-js@2'
import { corsPreflightResponse, json } from '../_shared/cors.ts'
import { askClaude, ClaudeError } from '../_shared/claude.ts'
import { type Source, toMessage, TRANSCRIBE_PROMPT, TRANSCRIPT_SCHEMA } from './transcribe.ts'

declare const EdgeRuntime: { waitUntil(work: Promise<unknown>): void }

const BUCKET = 'program-imports'
const MAX_FILES = 10
const MAX_BYTES = 10 * 1024 * 1024
const MAX_SHEET_CHARS = 200_000
/** Background work ends at 400 s on Supabase's paid plans and 150 s on the free one */
const TIME_LIMIT_MS = 380_000

const url = Deno.env.get('SUPABASE_URL') ?? ''
const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { persistSession: false } })

const reading = new Set<string>()
const TOO_LONG = 'This program is too long to read in one go. Upload it in parts, such as one block at a time.'

async function finish(id: string, values: Record<string, unknown>) {
  reading.delete(id)
  const { error } = await admin.from('ai_imports').update({ ...values, finished_at: new Date().toISOString() }).eq('id', id).eq('status', 'reading')
  if (error) console.error('Could not save import', id, error.message)
}
const fail = (id: string, error: string, billed = true) => finish(id, { status: 'failed', error, billed })

// Supabase is about to stop this worker: tell the coach rather than leave them waiting
addEventListener('beforeunload', () => {
  for (const id of reading) EdgeRuntime.waitUntil(fail(id, TOO_LONG))
})

async function load(paths: string[]): Promise<Source> {
  const files = await Promise.all(paths.map(async (path) => {
    const { data, error } = await admin.storage.from(BUCKET).download(path)
    if (error) throw new ClaudeError('The uploaded file could not be opened. Upload it again.')
    const bytes = new Uint8Array(await data.arrayBuffer())
    return { bytes, type: fileType(bytes) }
  }))
  if (files.reduce((n, f) => n + f.bytes.length, 0) > MAX_BYTES) throw new ClaudeError('These files are over 10 MB together.')
  return { files }
}

/** From the content, because a file's name and stated type can be wrong */
function fileType(b: Uint8Array): string {
  const starts = (...sig: number[]) => sig.every((v, i) => b[i] === v)
  if (starts(0x25, 0x50, 0x44, 0x46)) return 'application/pdf'
  if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg'
  if (starts(0x89, 0x50, 0x4e, 0x47)) return 'image/png'
  throw new ClaudeError('This is not a PDF, JPG or PNG.')
}

async function read(id: string, getSource: () => Source | Promise<Source>) {
  reading.add(id)
  try {
    const answer = await askClaude({
      system: TRANSCRIBE_PROMPT,
      messages: [toMessage(await getSource())],
      schema: TRANSCRIPT_SCHEMA,
      maxTokens: 64_000,
      timeoutMs: TIME_LIMIT_MS,
    })
    const spent = { model: answer.model, input_tokens: answer.inputTokens, output_tokens: answer.outputTokens, cost_usd: answer.costUsd }
    const result = JSON.parse(answer.text) as { problem: string; sessions: { rows: unknown[] }[] }
    if (!result.sessions.some((s) => s.rows.length)) {
      await finish(id, { ...spent, status: 'failed', error: result.problem || 'No exercises were found in this file.' })
    } else {
      await finish(id, { ...spent, status: 'done', result })
    }
  } catch (error) {
    if (!(error instanceof ClaudeError)) {
      console.error('Import', id, 'failed:', error)
      return fail(id, 'Something went wrong while reading this file. Try again.')
    }
    if (error.status === 504 || error.status === 413) return fail(id, TOO_LONG)
    if (error.status === 400) return fail(id, 'This file could not be read. If it has a password, remove it and try again.', false)
    await fail(id, error.message, error.billed)
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return corsPreflightResponse()
  try {
    const caller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY') ?? '', {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
      auth: { persistSession: false },
    })
    const { data: { user } } = await caller.auth.getUser()
    if (!user) return json({ error: 'Please sign in again.' }, 401)
    const { data: profile } = await admin.from('profiles').select('user_type').eq('id', user.id).maybeSingle()
    if (profile?.user_type !== 'coach') return json({ error: 'Only coaches can import programs.' }, 403)

    const { fileName, paths, sheetText } = await req.json().catch(() => ({}))
    const sheet = typeof sheetText === 'string' && sheetText.trim() ? sheetText : null
    const files: string[] = Array.isArray(paths) ? paths : []
    if (sheet && sheet.length > MAX_SHEET_CHARS) return json({ error: 'This spreadsheet is too big to read in one go. Choose fewer tabs.' }, 413)
    if (!sheet) {
      if (!files.length || files.length > MAX_FILES) return json({ error: `Upload one PDF, or up to ${MAX_FILES} photos.` }, 400)
      // The service key can open anyone's files, so only accept this coach's folder
      if (!files.every((p) => typeof p === 'string' && p.startsWith(`${user.id}/`) && !p.includes('..'))) return json({ error: 'File not found.' }, 403)
    }
    if (!Deno.env.get('ANTHROPIC_API_KEY')) return json({ error: 'AI import is not set up yet.' }, 503)

    const { data: slot, error } = await admin.rpc('start_ai_import', { p_coach: user.id, p_file_name: String(fileName ?? 'Program').slice(0, 200) })
    if (error) throw error
    if (!slot.id) {
      const message = slot.used >= slot.limit
        ? `You've used your ${slot.limit} AI imports this month. Spreadsheets and the template still import without a limit.`
        : 'Too many files could not be read this month. Try the template, or a spreadsheet with one exercise per row.'
      return json({ error: message, ...slot }, 429)
    }

    EdgeRuntime.waitUntil(read(slot.id, () => sheet ? { sheetText: sheet } : load(files)))
    return json(slot, 202)
  } catch (error) {
    console.error('smart-import error:', error)
    return json({ error: 'Something went wrong. Try again.' }, 500)
  }
})
